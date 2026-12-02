using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using PigeonWatch.BusinessObjects;
using PigeonWatch.Data.Entities;
using PigeonWatch.Data.Identity;
using PigeonWatch.Data.Mappers;

namespace PigeonWatch.Data.Repositories;

public class UserModerationRepository(
    PigeonWatchDbContext db,
    UserManager<ApplicationUser> userManager,
    ILookupNormalizer lookupNormalizer,
    IUserBanMapper userBanMapper,
    IAdminUserMapper adminUserMapper) : IUserModerationRepository
{
    public async Task<ModerationTarget?> GetTargetAsync(Guid userId, CancellationToken cancellationToken = default)
    {
        string normalizedAdminRole = lookupNormalizer.NormalizeName(RoleNames.Admin);
        ModerationTarget? target = await db.UserAccounts
            .AsNoTracking()
            .Where(e => e.Id == userId)
            .Select(e => new ModerationTarget(
                e.Id,
                db.UserRoles.Any(userRole => userRole.UserId == e.Id && userRole.Role.NormalizedName == normalizedAdminRole)))
            .FirstOrDefaultAsync(cancellationToken);

        return target;
    }

    public async Task RotateSecurityStampAsync(Guid userId, CancellationToken cancellationToken = default)
    {
        cancellationToken.ThrowIfCancellationRequested();

        ApplicationUser user = await userManager.FindByIdAsync(userId.ToString())
            ?? throw new InvalidOperationException($"User {userId} does not exist, so its security stamp cannot be rotated.");
        IdentityResult result = await userManager.UpdateSecurityStampAsync(user);

        if (!result.Succeeded)
            throw new InvalidOperationException($"Rotating the security stamp of user {userId} failed with {string.Join(", ", result.Errors.Select(error => error.Code))}.");
    }

    public async Task<AdminUserPage> SearchUsersAsync(string? query, int page, int pageSize, DateTime now, CancellationToken cancellationToken = default)
    {
        IQueryable<UserAccountEntity> users = db.UserAccounts.AsNoTracking();

        if (!string.IsNullOrWhiteSpace(query))
        {
            string normalizedQuery = lookupNormalizer.NormalizeName(query.Trim());
            users = users.Where(e => e.NormalizedDisplayName.Contains(normalizedQuery));
        }

        int totalCount = await users.CountAsync(cancellationToken);
        long skip = ((long)page - 1) * pageSize;

        if (skip >= totalCount)
            return new AdminUserPage([], totalCount);

        List<UserAccountEntity> entities = await users
            .OrderBy(e => e.NormalizedDisplayName)
            .ThenBy(e => e.Id)
            .Skip((int)skip)
            .Take(pageSize)
            .ToListAsync(cancellationToken);
        List<Guid> userIds = entities.Select(e => e.Id).ToList();
        HashSet<Guid> adminIds = await ReadAdminIdsAsync(userIds, cancellationToken);
        Dictionary<Guid, UserBan> activeBans = await ReadActiveBansAsync(userIds, now, cancellationToken);
        Dictionary<Guid, int> warningCounts = await Warnings(userIds)
            .GroupBy(e => e.Thread.UserId)
            .Select(group => new { UserId = group.Key, Count = group.Count() })
            .ToDictionaryAsync(row => row.UserId, row => row.Count, cancellationToken);
        List<AdminUserSummary> items = entities
            .Select(e => adminUserMapper.ToSummary(
                e,
                adminIds.Contains(e.Id),
                activeBans.GetValueOrDefault(e.Id),
                warningCounts.GetValueOrDefault(e.Id)))
            .ToList();

        return new AdminUserPage(items, totalCount);
    }

    public async Task<AdminUserDetail?> GetUserAsync(Guid userId, DateTime now, CancellationToken cancellationToken = default)
    {
        UserAccountEntity? entity = await db.UserAccounts
            .AsNoTracking()
            .FirstOrDefaultAsync(e => e.Id == userId, cancellationToken);

        if (entity is null)
            return null;

        List<Guid> userIds = [userId];
        HashSet<Guid> adminIds = await ReadAdminIdsAsync(userIds, cancellationToken);
        Dictionary<Guid, UserBan> activeBans = await ReadActiveBansAsync(userIds, now, cancellationToken);
        List<UserBanEntity> banEntities = await db.UserBans
            .AsNoTracking()
            .Where(e => e.UserId == userId)
            .OrderByDescending(e => e.CreateDate)
            .ThenByDescending(e => e.Id)
            .ToListAsync(cancellationToken);
        int warningCount = await Warnings(userIds).CountAsync(cancellationToken);
        int unacknowledgedWarningCount = await Warnings(userIds).CountAsync(e => e.AcknowledgedAt == null, cancellationToken);
        List<UserBan> bans = banEntities.Select(banEntity => userBanMapper.ToUserBan(banEntity)).ToList();

        return adminUserMapper.ToDetail(
            entity,
            adminIds.Contains(userId),
            activeBans.GetValueOrDefault(userId),
            bans,
            warningCount,
            unacknowledgedWarningCount);
    }

    private async Task<HashSet<Guid>> ReadAdminIdsAsync(List<Guid> userIds, CancellationToken cancellationToken = default)
    {
        string normalizedAdminRole = lookupNormalizer.NormalizeName(RoleNames.Admin);
        List<Guid> adminIds = await db.UserRoles
            .AsNoTracking()
            .Where(e => userIds.Contains(e.UserId) && e.Role.NormalizedName == normalizedAdminRole)
            .Select(e => e.UserId)
            .ToListAsync(cancellationToken);

        return adminIds.ToHashSet();
    }

    private async Task<Dictionary<Guid, UserBan>> ReadActiveBansAsync(List<Guid> userIds, DateTime now, CancellationToken cancellationToken = default)
    {
        List<UserBanEntity> entities = await db.ActiveUserBans(now)
            .AsNoTracking()
            .Where(e => userIds.Contains(e.UserId))
            .OrderByDescending(e => e.CreateDate)
            .ThenByDescending(e => e.Id)
            .ToListAsync(cancellationToken);

        return entities
            .GroupBy(e => e.UserId)
            .ToDictionary(group => group.Key, group => userBanMapper.ToUserBan(group.First()));
    }

    private IQueryable<AdminMessageEntity> Warnings(List<Guid> userIds)
    {
        return db.AdminMessages
            .AsNoTracking()
            .Where(e => userIds.Contains(e.Thread.UserId) && e.SenderId != e.Thread.UserId && e.IsWarning);
    }
}
