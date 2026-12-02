using System.Linq.Expressions;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
using PigeonWatch.BusinessObjects;
using PigeonWatch.Data.Entities;
using PigeonWatch.Data.Mappers;

namespace PigeonWatch.Data.Repositories;

public class SightingThreadRepository(PigeonWatchDbContext db, ISightingThreadMapper sightingThreadMapper) : ISightingThreadRepository
{
    private const int duplicateKeyRow = 2601;
    private const int uniqueConstraintViolation = 2627;
    private const string threadPairIndexName = "IX_SIGHTING_THREAD_SIGHTING_ID_PARTICIPANT_ID";

    public async Task<Guid?> GetSightingOwnerAsync(Guid sightingId, CancellationToken cancellationToken = default)
    {
        Guid? ownerId = await db.Sightings
            .Where(e => e.Id == sightingId)
            .Select(e => (Guid?)e.ReporterId)
            .FirstOrDefaultAsync(cancellationToken);

        return ownerId;
    }

    public async Task<SightingAccess?> GetSightingAccessAsync(Guid sightingId, DateTime now, CancellationToken cancellationToken = default)
    {
        IQueryable<UserBanEntity> activeBans = db.ActiveUserBans(now);
        SightingAccess? access = await db.Sightings
            .Where(e => e.Id == sightingId)
            .Select(e => new SightingAccess(e.ReporterId, e.RemovedAt, activeBans.Any(ban => ban.UserId == e.ReporterId)))
            .FirstOrDefaultAsync(cancellationToken);

        return access;
    }

    public async Task<SightingThread?> FindThreadAsync(Guid sightingId, Guid participantId, DateTime now, CancellationToken cancellationToken = default)
    {
        SightingThreadEntity? entity = await ThreadsWithNames()
            .FirstOrDefaultAsync(e => e.SightingId == sightingId && e.ParticipantId == participantId, cancellationToken);

        if (entity is null)
            return null;

        return await ToThreadForUserAsync(entity, participantId, now, cancellationToken);
    }

    public async Task<SightingThread?> GetThreadForUserAsync(Guid sightingId, Guid threadId, Guid userId, DateTime now, CancellationToken cancellationToken = default)
    {
        SightingThreadEntity? entity = await ThreadsWithNames()
            .FirstOrDefaultAsync(
                e => e.Id == threadId && e.SightingId == sightingId && (e.ParticipantId == userId || e.Sighting.ReporterId == userId),
                cancellationToken);

        if (entity is null)
            return null;

        return await ToThreadForUserAsync(entity, userId, now, cancellationToken);
    }

    public async Task<bool> IsThreadVisibleToUserAsync(Guid sightingId, Guid threadId, Guid userId, CancellationToken cancellationToken = default)
    {
        return await db.SightingThreads
            .AnyAsync(
                e => e.Id == threadId && e.SightingId == sightingId && (e.ParticipantId == userId || e.Sighting.ReporterId == userId),
                cancellationToken);
    }

    public async Task<(SightingThread Thread, SightingMessage Message)?> StartOrAppendAsync(Guid sightingId, Guid participantId, string text, DateTime now, CancellationToken cancellationToken = default)
    {
        UserAccountEntity? participant = await db.UserAccounts.FindAsync([participantId], cancellationToken);

        if (participant is null)
            return null;

        SightingEntity? sighting = await db.Sightings
            .Include(e => e.Reporter)
            .FirstOrDefaultAsync(e => e.Id == sightingId, cancellationToken);

        if (sighting is null)
            return null;

        SightingThreadEntity? existing = await FindTrackedThreadAsync(sightingId, participantId, cancellationToken);
        bool reporterBanned = await IsReporterBannedAsync(sighting.ReporterId, now, cancellationToken);

        if (existing is not null)
            return await AppendToThreadAsync(existing, participant, text, now, reporterBanned, cancellationToken);

        SightingThreadEntity thread = new()
        {
            SightingId = sightingId,
            Sighting = sighting,
            ParticipantId = participantId,
            Participant = participant,
            LastMessageAt = now
        };
        db.SightingThreads.Add(thread);
        SightingMessageEntity message = AddMessage(thread, participant, text);

        try
        {
            await db.SaveChangesAsync(cancellationToken);
        }
        catch (DbUpdateException exception) when (IsDuplicateThread(exception))
        {
            db.Entry(message).State = EntityState.Detached;
            db.Entry(thread).State = EntityState.Detached;
            SightingThreadEntity? winner = await FindTrackedThreadAsync(sightingId, participantId, cancellationToken);

            if (winner is null)
                throw;

            return await AppendToThreadAsync(winner, participant, text, now, reporterBanned, cancellationToken);
        }

        return (sightingThreadMapper.ToThread(thread, false, reporterBanned), sightingThreadMapper.ToMessage(message));
    }

    public async Task<SightingMessage?> AppendAsync(Guid sightingId, Guid threadId, Guid senderId, string text, DateTime now, CancellationToken cancellationToken = default)
    {
        UserAccountEntity? sender = await db.UserAccounts.FindAsync([senderId], cancellationToken);

        if (sender is null)
            return null;

        SightingThreadEntity? thread = await FindTrackedThreadForUserAsync(sightingId, threadId, senderId, cancellationToken);

        if (thread is null)
            return null;

        thread.LastMessageAt = now;
        SightingMessageEntity message = AddMessage(thread, sender, text);
        await db.SaveChangesAsync(cancellationToken);

        return sightingThreadMapper.ToMessage(message);
    }

    public async Task<SightingThreadPage> ListThreadsForSightingAsync(Guid sightingId, Guid userId, int page, int pageSize, DateTime now, CancellationToken cancellationToken = default)
    {
        IQueryable<SightingThreadEntity> query = db.SightingThreads
            .AsNoTracking()
            .Where(e => e.SightingId == sightingId && (e.Sighting.ReporterId == userId || e.ParticipantId == userId));

        return await ListThreadPageAsync(query, userId, page, pageSize, now, cancellationToken);
    }

    public async Task<SightingThreadPage> ListThreadsForUserAsync(Guid userId, int page, int pageSize, DateTime now, CancellationToken cancellationToken = default)
    {
        IQueryable<SightingThreadEntity> query = ParticipantThreads(userId).Concat(OwnerThreads(userId));

        return await ListThreadPageAsync(query, userId, page, pageSize, now, cancellationToken);
    }

    public async Task<SightingMessagePage> ListMessagesAsync(Guid sightingId, Guid threadId, Guid userId, int page, int pageSize, CancellationToken cancellationToken = default)
    {
        IQueryable<SightingMessageEntity> query = db.SightingMessages
            .AsNoTracking()
            .Where(e => e.ThreadId == threadId
                && e.Thread.SightingId == sightingId
                && (e.Thread.ParticipantId == userId || e.Thread.Sighting.ReporterId == userId));

        int totalCount = await query.CountAsync(cancellationToken);
        long skip = ((long)page - 1) * pageSize;

        if (skip >= totalCount)
            return new SightingMessagePage([], totalCount);

        List<SightingMessageEntity> entities = await query
            .OrderByDescending(e => e.CreateDate)
            .ThenByDescending(e => e.Id)
            .Skip((int)skip)
            .Take(pageSize)
            .Include(e => e.Sender)
            .ToListAsync(cancellationToken);

        return new SightingMessagePage(entities.Select(sightingThreadMapper.ToMessage).ToList(), totalCount);
    }

    public async Task<bool> MarkReadAsync(Guid sightingId, Guid threadId, Guid userId, DateTime seenAt, DateTime now, CancellationToken cancellationToken = default)
    {
        SightingThreadEntity? thread = await FindTrackedThreadForUserAsync(sightingId, threadId, userId, cancellationToken);

        if (thread is null)
            return false;

        MarkSideRead(thread, userId, seenAt < now ? seenAt : now);
        await db.SaveChangesAsync(cancellationToken);

        return true;
    }

    public async Task<int> CountUnreadMessagesAsync(Guid userId, CancellationToken cancellationToken = default)
    {
        int participantCount = await UnreadAsParticipant(userId).CountAsync(cancellationToken);
        int ownerCount = await UnreadAsOwner(userId).CountAsync(cancellationToken);

        return participantCount + ownerCount;
    }

    private IQueryable<SightingThreadEntity> ParticipantThreads(Guid userId)
    {
        return db.SightingThreads
            .AsNoTracking()
            .Where(e => e.ParticipantId == userId);
    }

    private IQueryable<SightingThreadEntity> OwnerThreads(Guid userId)
    {
        return db.Sightings
            .AsNoTracking()
            .Where(s => s.ReporterId == userId)
            .Join(db.SightingThreads, s => s.Id, e => e.SightingId, (s, e) => e)
            .Where(e => e.ParticipantId != userId);
    }

    private IQueryable<SightingMessageEntity> UnreadAsParticipant(Guid userId)
    {
        return ParticipantThreads(userId)
            .Join(db.SightingMessages, e => e.Id, m => m.ThreadId, (e, m) => new { Thread = e, Message = m })
            .Where(x => x.Message.SenderId != userId
                && (x.Thread.ParticipantLastReadAt == null || x.Message.CreateDate > x.Thread.ParticipantLastReadAt))
            .Select(x => x.Message);
    }

    private IQueryable<SightingMessageEntity> UnreadAsOwner(Guid userId)
    {
        return OwnerThreads(userId)
            .Join(db.SightingMessages, e => e.Id, m => m.ThreadId, (e, m) => new { Thread = e, Message = m })
            .Where(x => x.Message.SenderId != userId
                && (x.Thread.OwnerLastReadAt == null || x.Message.CreateDate > x.Thread.OwnerLastReadAt))
            .Select(x => x.Message);
    }

    private async Task<SightingThreadPage> ListThreadPageAsync(IQueryable<SightingThreadEntity> query, Guid userId, int page, int pageSize, DateTime now, CancellationToken cancellationToken = default)
    {
        int totalCount = await query.CountAsync(cancellationToken);
        long skip = ((long)page - 1) * pageSize;

        if (skip >= totalCount)
            return new SightingThreadPage([], totalCount);

        List<SightingThreadEntity> entities = await query
            .OrderByDescending(e => e.LastMessageAt)
            .ThenByDescending(e => e.Id)
            .Skip((int)skip)
            .Take(pageSize)
            .Include(e => e.Sighting)
            .ThenInclude(e => e.Reporter)
            .Include(e => e.Participant)
            .ToListAsync(cancellationToken);

        return new SightingThreadPage(await ToThreadsForUserAsync(entities, userId, now, cancellationToken), totalCount);
    }

    private async Task<(SightingThread Thread, SightingMessage Message)?> AppendToThreadAsync(
        SightingThreadEntity thread,
        UserAccountEntity sender,
        string text,
        DateTime now,
        bool reporterBanned,
        CancellationToken cancellationToken = default)
    {
        thread.LastMessageAt = now;
        SightingMessageEntity message = AddMessage(thread, sender, text);
        await db.SaveChangesAsync(cancellationToken);

        return (sightingThreadMapper.ToThread(thread, false, reporterBanned), sightingThreadMapper.ToMessage(message));
    }

    private async Task<SightingThread> ToThreadForUserAsync(SightingThreadEntity entity, Guid userId, DateTime now, CancellationToken cancellationToken = default)
    {
        List<SightingThread> threads = await ToThreadsForUserAsync([entity], userId, now, cancellationToken);

        return threads[0];
    }

    private async Task<List<SightingThread>> ToThreadsForUserAsync(List<SightingThreadEntity> entities, Guid userId, DateTime now, CancellationToken cancellationToken = default)
    {
        if (entities.Count == 0)
            return [];

        List<Guid> threadIds = entities.Select(e => e.Id).ToList();
        List<Guid> unreadIds = await db.SightingThreads
            .AsNoTracking()
            .Where(e => threadIds.Contains(e.Id))
            .Where(IsUnreadFor(userId))
            .Select(e => e.Id)
            .ToListAsync(cancellationToken);
        HashSet<Guid> unread = unreadIds.ToHashSet();
        List<Guid> reporterIds = entities.Select(e => e.Sighting.ReporterId).Distinct().ToList();
        List<Guid> bannedReporterIds = await db.ActiveUserBans(now)
            .Where(ban => reporterIds.Contains(ban.UserId))
            .Select(ban => ban.UserId)
            .ToListAsync(cancellationToken);
        HashSet<Guid> banned = bannedReporterIds.ToHashSet();

        return entities.Select(e => sightingThreadMapper.ToThread(e, unread.Contains(e.Id), banned.Contains(e.Sighting.ReporterId))).ToList();
    }

    private async Task<bool> IsReporterBannedAsync(Guid reporterId, DateTime now, CancellationToken cancellationToken = default)
    {
        bool banned = await db.ActiveUserBans(now).AnyAsync(ban => ban.UserId == reporterId, cancellationToken);

        return banned;
    }

    private Task<SightingThreadEntity?> FindTrackedThreadForUserAsync(Guid sightingId, Guid threadId, Guid userId, CancellationToken cancellationToken = default)
    {
        return db.SightingThreads
            .FirstOrDefaultAsync(
                e => e.Id == threadId && e.SightingId == sightingId && (e.ParticipantId == userId || e.Sighting.ReporterId == userId),
                cancellationToken);
    }

    private static void MarkSideRead(SightingThreadEntity thread, Guid userId, DateTime readUpTo)
    {
        if (thread.ParticipantId == userId)
            thread.ParticipantLastReadAt = Later(thread.ParticipantLastReadAt, readUpTo);
        else
            thread.OwnerLastReadAt = Later(thread.OwnerLastReadAt, readUpTo);
    }

    private static DateTime Later(DateTime? marker, DateTime readUpTo)
    {
        if (marker is null || readUpTo > marker.Value)
            return readUpTo;

        return marker.Value;
    }

    private static Expression<Func<SightingThreadEntity, bool>> IsUnreadFor(Guid userId)
    {
        return e => e.Messages.Any(m => m.SenderId != userId
            && (e.ParticipantId == userId
                ? e.ParticipantLastReadAt == null || m.CreateDate > e.ParticipantLastReadAt
                : e.OwnerLastReadAt == null || m.CreateDate > e.OwnerLastReadAt));
    }

    private SightingMessageEntity AddMessage(SightingThreadEntity thread, UserAccountEntity sender, string text)
    {
        SightingMessageEntity message = sightingThreadMapper.ToMessageEntity(new NewSightingMessage(thread.Id, sender.Id, text));
        message.Thread = thread;
        message.Sender = sender;
        db.SightingMessages.Add(message);

        return message;
    }

    private Task<SightingThreadEntity?> FindTrackedThreadAsync(Guid sightingId, Guid participantId, CancellationToken cancellationToken = default)
    {
        return db.SightingThreads
            .Include(e => e.Sighting)
            .ThenInclude(e => e.Reporter)
            .Include(e => e.Participant)
            .FirstOrDefaultAsync(e => e.SightingId == sightingId && e.ParticipantId == participantId, cancellationToken);
    }

    private IQueryable<SightingThreadEntity> ThreadsWithNames()
    {
        return db.SightingThreads
            .AsNoTracking()
            .Include(e => e.Sighting)
            .ThenInclude(e => e.Reporter)
            .Include(e => e.Participant);
    }

    private static bool IsDuplicateThread(DbUpdateException exception)
    {
        return exception.InnerException is SqlException { Number: duplicateKeyRow or uniqueConstraintViolation } sqlException
            && sqlException.Message.Contains(threadPairIndexName, StringComparison.Ordinal);
    }
}
