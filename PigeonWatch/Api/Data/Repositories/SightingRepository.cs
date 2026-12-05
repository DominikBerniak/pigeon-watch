using Microsoft.EntityFrameworkCore;
using PigeonWatch.BusinessObjects;
using PigeonWatch.Data.Entities;
using PigeonWatch.Data.Mappers;

namespace PigeonWatch.Data.Repositories;

public class SightingRepository(PigeonWatchDbContext db, ISightingMapper sightingMapper) : ISightingRepository
{
    public async Task<Sighting?> CreateAsync(NewSighting sighting, CancellationToken cancellationToken = default)
    {
        UserAccountEntity? reporter = await db.UserAccounts.FindAsync([sighting.ReporterId], cancellationToken);

        if (reporter is null)
            return null;

        SightingEntity entity = sightingMapper.ToEntity(sighting);
        entity.Reporter = reporter;
        db.Sightings.Add(entity);
        await db.SaveChangesAsync(cancellationToken);

        return sightingMapper.ToSighting(entity, false);
    }

    public async Task<Sighting?> GetByIdAsync(Guid id, DateTime now, CancellationToken cancellationToken = default)
    {
        SightingEntity? entity = await db.Sightings
            .AsNoTracking()
            .Include(e => e.Reporter)
            .FirstOrDefaultAsync(e => e.Id == id, cancellationToken);

        if (entity is null)
            return null;

        return sightingMapper.ToSighting(entity, await IsReporterBannedAsync(entity.ReporterId, now, cancellationToken));
    }

    public async Task<IReadOnlyList<Sighting>> ListInBoxAsync(
        double minLatitude,
        double maxLatitude,
        double minLongitude,
        double maxLongitude,
        IReadOnlyCollection<SightingStatus> statuses,
        IReadOnlyCollection<SightingCriticality> criticalities,
        int take,
        bool includeRemoved,
        DateTime now,
        CancellationToken cancellationToken = default)
    {
        List<SightingStatus> statusList = statuses.ToList();
        IQueryable<SightingEntity> query = db.Sightings
            .AsNoTracking()
            .Include(e => e.Reporter)
            .Where(e => e.Latitude >= minLatitude
                && e.Latitude <= maxLatitude
                && e.Longitude >= minLongitude
                && e.Longitude <= maxLongitude
                && statusList.Contains(e.Status));

        if (!includeRemoved)
            query = WithoutHidden(query, now);

        if (criticalities.Count > 0)
        {
            List<SightingCriticality> criticalityList = criticalities.ToList();
            query = query.Where(e => criticalityList.Contains(e.Criticality));
        }

        List<SightingEntity> entities = await query
            .OrderByDescending(e => e.CreateDate)
            .Take(take)
            .ToListAsync(cancellationToken);

        return await ToSightingsAsync(entities, now, cancellationToken);
    }

    public async Task<SightingPage> ListPageInRadiusAsync(
        GeoRadiusFilter radius,
        IReadOnlyCollection<SightingStatus> statuses,
        IReadOnlyCollection<SightingCriticality> criticalities,
        int skip,
        int take,
        bool includeRemoved,
        DateTime now,
        CancellationToken cancellationToken = default)
    {
        const double radiansPerDegree = Math.PI / 180;
        double minLatitude = radius.Box.MinLatitude;
        double maxLatitude = radius.Box.MaxLatitude;
        double minLongitude = radius.Box.MinLongitude;
        double maxLongitude = radius.Box.MaxLongitude;
        double centreLatitude = radius.CentreLatitudeRadians;
        double centreLongitude = radius.CentreLongitudeRadians;
        double cosCentreLatitude = radius.CosCentreLatitude;
        double halfChordThreshold = radius.HalfChordThreshold;
        List<SightingStatus> statusList = statuses.ToList();
        IQueryable<SightingEntity> query = db.Sightings
            .AsNoTracking()
            .Where(e => e.Latitude >= minLatitude
                && e.Latitude <= maxLatitude
                && e.Longitude >= minLongitude
                && e.Longitude <= maxLongitude
                && statusList.Contains(e.Status))
            .Where(e =>
                Math.Sin((e.Latitude * radiansPerDegree - centreLatitude) / 2) * Math.Sin((e.Latitude * radiansPerDegree - centreLatitude) / 2)
                + cosCentreLatitude * Math.Cos(e.Latitude * radiansPerDegree)
                    * Math.Sin((e.Longitude * radiansPerDegree - centreLongitude) / 2) * Math.Sin((e.Longitude * radiansPerDegree - centreLongitude) / 2)
                <= halfChordThreshold);

        if (!includeRemoved)
            query = WithoutHidden(query, now);

        if (criticalities.Count > 0)
        {
            List<SightingCriticality> criticalityList = criticalities.ToList();
            query = query.Where(e => criticalityList.Contains(e.Criticality));
        }

        int totalCount = await query.CountAsync(cancellationToken);
        List<SightingEntity> entities = await query
            .OrderByDescending(e => e.Criticality)
            .ThenBy(e => e.CreateDate)
            .ThenBy(e => e.Id)
            .Skip(skip)
            .Take(take)
            .Include(e => e.Reporter)
            .ToListAsync(cancellationToken);

        return new SightingPage(await ToSightingsAsync(entities, now, cancellationToken), totalCount);
    }

    public async Task<IReadOnlyList<Sighting>> ListByReporterAsync(Guid reporterId, int take, DateTime now, CancellationToken cancellationToken = default)
    {
        List<SightingEntity> entities = await db.Sightings
            .AsNoTracking()
            .Include(e => e.Reporter)
            .Where(e => e.ReporterId == reporterId)
            .OrderByDescending(e => e.CreateDate)
            .Take(take)
            .ToListAsync(cancellationToken);

        return await ToSightingsAsync(entities, now, cancellationToken);
    }

    public async Task<DateTime?> GetLatestCreateDateByReporterAsync(Guid reporterId, CancellationToken cancellationToken = default)
    {
        DateTime? latest = await db.Sightings
            .Where(e => e.ReporterId == reporterId)
            .OrderByDescending(e => e.CreateDate)
            .Select(e => (DateTime?)e.CreateDate)
            .FirstOrDefaultAsync(cancellationToken);

        return latest is null ? null : DateTime.SpecifyKind(latest.Value, DateTimeKind.Utc);
    }

    public async Task<SightingPhotoAccess?> GetPhotoAccessAsync(Guid sightingId, DateTime now, CancellationToken cancellationToken = default)
    {
        IQueryable<UserBanEntity> activeBans = db.ActiveUserBans(now);
        SightingPhotoAccess? photoAccess = await db.Sightings
            .Where(e => e.Id == sightingId)
            .Select(e => new SightingPhotoAccess(
                new SightingAccess(e.ReporterId, e.RemovedAt, activeBans.Any(ban => ban.UserId == e.ReporterId)),
                e.PhotoBlobName))
            .FirstOrDefaultAsync(cancellationToken);

        return photoAccess;
    }

    public async Task<SightingUpdateOutcome?> UpdateAsync(
        Guid sightingId,
        Guid reporterId,
        SightingUpdate update,
        SightingPhotoChange photoChange,
        string? newPhotoBlobName,
        CancellationToken cancellationToken = default)
    {
        SightingEntity? entity = await db.Sightings
            .Include(e => e.Reporter)
            .FirstOrDefaultAsync(e => e.Id == sightingId && e.ReporterId == reporterId, cancellationToken);

        if (entity is null)
            return null;

        string? previousBlobName = entity.PhotoBlobName;
        entity.Name = update.Name;
        entity.Description = update.Description;
        entity.Behaviour = update.Behaviour;
        entity.Status = update.Status;
        entity.Criticality = update.Criticality;

        if (photoChange == SightingPhotoChange.Replace)
            entity.PhotoBlobName = newPhotoBlobName;
        else if (photoChange == SightingPhotoChange.Remove)
            entity.PhotoBlobName = null;

        await db.SaveChangesAsync(cancellationToken);
        string? replacedBlobName = photoChange == SightingPhotoChange.Keep ? null : previousBlobName;

        return new SightingUpdateOutcome(sightingMapper.ToSighting(entity, false), replacedBlobName);
    }

    public async Task<Sighting?> RemoveAsync(Guid sightingId, Guid removedBy, DateTime removedAt, CancellationToken cancellationToken = default)
    {
        SightingEntity? entity = await db.Sightings
            .Include(e => e.Reporter)
            .FirstOrDefaultAsync(e => e.Id == sightingId, cancellationToken);

        if (entity is null)
            return null;

        if (entity.RemovedAt is null)
        {
            entity.RemovedAt = removedAt;
            entity.RemovedBy = removedBy;
            await db.SaveChangesAsync(cancellationToken);
        }

        return sightingMapper.ToSighting(entity, await IsReporterBannedAsync(entity.ReporterId, removedAt, cancellationToken));
    }

    public async Task<Sighting?> RestoreAsync(Guid sightingId, DateTime now, CancellationToken cancellationToken = default)
    {
        SightingEntity? entity = await db.Sightings
            .Include(e => e.Reporter)
            .FirstOrDefaultAsync(e => e.Id == sightingId, cancellationToken);

        if (entity is null)
            return null;

        if (entity.RemovedAt is not null || entity.RemovedBy is not null)
        {
            entity.RemovedAt = null;
            entity.RemovedBy = null;
            await db.SaveChangesAsync(cancellationToken);
        }

        return sightingMapper.ToSighting(entity, await IsReporterBannedAsync(entity.ReporterId, now, cancellationToken));
    }

    public async Task<bool> HasOtherUserEngagementAsync(Guid sightingId, Guid reporterId, CancellationToken cancellationToken = default)
    {
        bool engaged = await db.Sightings
            .Where(e => e.Id == sightingId)
            .Select(e => db.SightingComments.Any(comment => comment.SightingId == sightingId && comment.AuthorId != reporterId && comment.DeletedAt == null)
                || db.SightingThreads.Any(thread => thread.SightingId == sightingId))
            .FirstOrDefaultAsync(cancellationToken);

        return engaged;
    }

    private IQueryable<SightingEntity> WithoutHidden(IQueryable<SightingEntity> query, DateTime now)
    {
        IQueryable<UserBanEntity> activeBans = db.ActiveUserBans(now);

        return query.Where(e => e.RemovedAt == null && !activeBans.Any(ban => ban.UserId == e.ReporterId));
    }

    private async Task<bool> IsReporterBannedAsync(Guid reporterId, DateTime now, CancellationToken cancellationToken = default)
    {
        bool banned = await db.ActiveUserBans(now).AnyAsync(ban => ban.UserId == reporterId, cancellationToken);

        return banned;
    }

    private async Task<List<Sighting>> ToSightingsAsync(List<SightingEntity> entities, DateTime now, CancellationToken cancellationToken = default)
    {
        if (entities.Count == 0)
            return [];

        List<Guid> reporterIds = entities.Select(e => e.ReporterId).Distinct().ToList();
        List<Guid> bannedReporterIds = await db.ActiveUserBans(now)
            .Where(ban => reporterIds.Contains(ban.UserId))
            .Select(ban => ban.UserId)
            .ToListAsync(cancellationToken);
        HashSet<Guid> banned = bannedReporterIds.ToHashSet();

        return entities.Select(e => sightingMapper.ToSighting(e, banned.Contains(e.ReporterId))).ToList();
    }
}
