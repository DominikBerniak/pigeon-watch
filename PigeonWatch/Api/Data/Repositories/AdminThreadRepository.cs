using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
using PigeonWatch.BusinessObjects;
using PigeonWatch.Data.Entities;
using PigeonWatch.Data.Mappers;

namespace PigeonWatch.Data.Repositories;

public class AdminThreadRepository(PigeonWatchDbContext db, IAdminThreadMapper adminThreadMapper) : IAdminThreadRepository
{
    private const int duplicateKeyRow = 2601;
    private const int uniqueConstraintViolation = 2627;
    private const string threadUserIndexName = "IX_ADMIN_THREAD_USER_ID";

    public async Task<AdminThread?> GetThreadForUserAsync(Guid userId, CancellationToken cancellationToken = default)
    {
        AdminThreadEntity? entity = await db.AdminThreads
            .AsNoTracking()
            .FirstOrDefaultAsync(e => e.UserId == userId, cancellationToken);

        if (entity is null)
            return null;

        bool hasUnread = await UnreadForUser(userId).AnyAsync(cancellationToken);
        int unacknowledgedWarningCount = await PendingWarnings(userId).CountAsync(cancellationToken);

        return adminThreadMapper.ToThread(entity, hasUnread, unacknowledgedWarningCount);
    }

    public async Task<AdminMessage?> PostAsAdminAsync(Guid userId, Guid adminId, string text, bool isWarning, DateTime now, CancellationToken cancellationToken = default)
    {
        UserAccountEntity? sender = await db.UserAccounts.FindAsync([adminId], cancellationToken);

        if (sender is null)
            return null;

        AdminThreadEntity? existing = await FindTrackedThreadAsync(userId, cancellationToken);

        if (existing is not null)
            return await AppendAsync(existing, adminId, text, isWarning, now, cancellationToken);

        AdminThreadEntity thread = new()
        {
            UserId = userId,
            LastMessageAt = now
        };
        db.AdminThreads.Add(thread);
        AdminMessageEntity message = AddMessage(thread, adminId, text, isWarning);

        try
        {
            await db.SaveChangesAsync(cancellationToken);
        }
        catch (DbUpdateException exception) when (IsDuplicateThread(exception))
        {
            db.Entry(message).State = EntityState.Detached;
            db.Entry(thread).State = EntityState.Detached;
            AdminThreadEntity? winner = await FindTrackedThreadAsync(userId, cancellationToken);

            if (winner is null)
                throw;

            return await AppendAsync(winner, adminId, text, isWarning, now, cancellationToken);
        }

        return adminThreadMapper.ToMessage(message, userId);
    }

    public async Task<AdminMessage?> ReplyAsUserAsync(Guid userId, string text, DateTime now, CancellationToken cancellationToken = default)
    {
        AdminThreadEntity? thread = await FindTrackedThreadAsync(userId, cancellationToken);

        if (thread is null)
            return null;

        return await AppendAsync(thread, userId, text, false, now, cancellationToken);
    }

    public async Task<AdminMessagePage?> ListMessagesAsync(Guid userId, int page, int pageSize, CancellationToken cancellationToken = default)
    {
        Guid? threadId = await db.AdminThreads
            .Where(e => e.UserId == userId)
            .Select(e => (Guid?)e.Id)
            .FirstOrDefaultAsync(cancellationToken);

        if (threadId is null)
            return null;

        IQueryable<AdminMessageEntity> query = db.AdminMessages
            .AsNoTracking()
            .Where(e => e.ThreadId == threadId.Value);
        int totalCount = await query.CountAsync(cancellationToken);
        long skip = ((long)page - 1) * pageSize;

        if (skip >= totalCount)
            return new AdminMessagePage([], totalCount);

        List<AdminMessageEntity> entities = await query
            .OrderByDescending(e => e.CreateDate)
            .ThenByDescending(e => e.Id)
            .Skip((int)skip)
            .Take(pageSize)
            .ToListAsync(cancellationToken);

        return new AdminMessagePage(entities.Select(entity => adminThreadMapper.ToMessage(entity, userId)).ToList(), totalCount);
    }

    public async Task<bool> MarkUserReadAsync(Guid userId, DateTime seenAt, DateTime now, CancellationToken cancellationToken = default)
    {
        AdminThreadEntity? thread = await FindTrackedThreadAsync(userId, cancellationToken);

        if (thread is null)
            return false;

        thread.UserLastReadAt = Later(thread.UserLastReadAt, seenAt < now ? seenAt : now);
        await db.SaveChangesAsync(cancellationToken);

        return true;
    }

    public async Task<bool> MarkAdminReadAsync(Guid userId, DateTime seenAt, DateTime now, CancellationToken cancellationToken = default)
    {
        AdminThreadEntity? thread = await FindTrackedThreadAsync(userId, cancellationToken);

        if (thread is null)
            return false;

        thread.AdminLastReadAt = Later(thread.AdminLastReadAt, seenAt < now ? seenAt : now);
        await db.SaveChangesAsync(cancellationToken);

        return true;
    }

    public async Task<AdminMessage?> GetMessageForUserAsync(Guid userId, Guid messageId, CancellationToken cancellationToken = default)
    {
        AdminMessageEntity? entity = await db.AdminMessages
            .AsNoTracking()
            .FirstOrDefaultAsync(e => e.Id == messageId && e.Thread.UserId == userId, cancellationToken);

        if (entity is null)
            return null;

        return adminThreadMapper.ToMessage(entity, userId);
    }

    public async Task<AdminMessage?> AcknowledgeAsync(Guid userId, Guid messageId, DateTime now, CancellationToken cancellationToken = default)
    {
        AdminMessageEntity? entity = await db.AdminMessages
            .FirstOrDefaultAsync(
                e => e.Id == messageId && e.Thread.UserId == userId && e.IsWarning && e.SenderId != userId,
                cancellationToken);

        if (entity is null)
            return null;

        if (entity.AcknowledgedAt is null)
        {
            entity.AcknowledgedAt = now;
            await db.SaveChangesAsync(cancellationToken);
        }

        return adminThreadMapper.ToMessage(entity, userId);
    }

    public async Task<PendingWarning?> GetPendingWarningAsync(Guid userId, CancellationToken cancellationToken = default)
    {
        AdminMessageEntity? entity = await PendingWarnings(userId)
            .OrderBy(e => e.CreateDate)
            .ThenBy(e => e.Id)
            .FirstOrDefaultAsync(cancellationToken);

        if (entity is null)
            return null;

        return adminThreadMapper.ToPendingWarning(entity);
    }

    public async Task<int> CountUnreadForUserAsync(Guid userId, CancellationToken cancellationToken = default)
    {
        int count = await UnreadForUser(userId).CountAsync(cancellationToken);

        return count;
    }

    public async Task<int> CountUnreadForAdminsAsync(Guid excludedUserId, CancellationToken cancellationToken = default)
    {
        int count = await db.AdminMessages
            .AsNoTracking()
            .Where(e => e.Thread.UserId != excludedUserId
                && e.SenderId == e.Thread.UserId
                && (e.Thread.AdminLastReadAt == null || e.CreateDate > e.Thread.AdminLastReadAt))
            .CountAsync(cancellationToken);

        return count;
    }

    public async Task<AdminThreadPage> ListForAdminsAsync(Guid excludedUserId, int page, int pageSize, CancellationToken cancellationToken = default)
    {
        IQueryable<AdminThreadEntity> query = db.AdminThreads
            .AsNoTracking()
            .Where(e => e.UserId != excludedUserId);
        int totalCount = await query.CountAsync(cancellationToken);
        long skip = ((long)page - 1) * pageSize;

        if (skip >= totalCount)
            return new AdminThreadPage([], totalCount);

        List<AdminThreadEntity> entities = await query
            .Include(e => e.User)
            .OrderByDescending(e => e.LastMessageAt)
            .ThenByDescending(e => e.Id)
            .Skip((int)skip)
            .Take(pageSize)
            .ToListAsync(cancellationToken);
        List<Guid> threadIds = entities.Select(e => e.Id).ToList();
        List<Guid> unreadThreadIds = await db.AdminMessages
            .AsNoTracking()
            .Where(e => threadIds.Contains(e.ThreadId)
                && e.SenderId == e.Thread.UserId
                && (e.Thread.AdminLastReadAt == null || e.CreateDate > e.Thread.AdminLastReadAt))
            .Select(e => e.ThreadId)
            .Distinct()
            .ToListAsync(cancellationToken);
        HashSet<Guid> unread = unreadThreadIds.ToHashSet();

        return new AdminThreadPage(entities.Select(e => adminThreadMapper.ToSummary(e, unread.Contains(e.Id))).ToList(), totalCount);
    }

    private IQueryable<AdminMessageEntity> UnreadForUser(Guid userId)
    {
        return db.AdminMessages
            .AsNoTracking()
            .Where(e => e.Thread.UserId == userId
                && e.SenderId != userId
                && (e.Thread.UserLastReadAt == null || e.CreateDate > e.Thread.UserLastReadAt));
    }

    private IQueryable<AdminMessageEntity> PendingWarnings(Guid userId)
    {
        return db.AdminMessages
            .AsNoTracking()
            .Where(e => e.Thread.UserId == userId
                && e.SenderId != userId
                && e.IsWarning
                && e.AcknowledgedAt == null);
    }

    private async Task<AdminMessage> AppendAsync(AdminThreadEntity thread, Guid senderId, string text, bool isWarning, DateTime now, CancellationToken cancellationToken = default)
    {
        thread.LastMessageAt = now;
        AdminMessageEntity message = AddMessage(thread, senderId, text, isWarning);
        await db.SaveChangesAsync(cancellationToken);

        return adminThreadMapper.ToMessage(message, thread.UserId);
    }

    private AdminMessageEntity AddMessage(AdminThreadEntity thread, Guid senderId, string text, bool isWarning)
    {
        AdminMessageEntity message = adminThreadMapper.ToMessageEntity(new NewAdminMessage(thread.Id, senderId, text, isWarning));
        message.Thread = thread;
        db.AdminMessages.Add(message);

        return message;
    }

    private Task<AdminThreadEntity?> FindTrackedThreadAsync(Guid userId, CancellationToken cancellationToken = default)
    {
        return db.AdminThreads.FirstOrDefaultAsync(e => e.UserId == userId, cancellationToken);
    }

    private static DateTime Later(DateTime? marker, DateTime readUpTo)
    {
        if (marker is null || readUpTo > marker.Value)
            return readUpTo;

        return marker.Value;
    }

    private static bool IsDuplicateThread(DbUpdateException exception)
    {
        return exception.InnerException is SqlException { Number: duplicateKeyRow or uniqueConstraintViolation } sqlException
            && sqlException.Message.Contains(threadUserIndexName, StringComparison.Ordinal);
    }
}
