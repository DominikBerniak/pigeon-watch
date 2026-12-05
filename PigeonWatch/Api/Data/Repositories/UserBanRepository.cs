using Microsoft.EntityFrameworkCore;
using PigeonWatch.BusinessObjects;
using PigeonWatch.Data.Entities;
using PigeonWatch.Data.Mappers;

namespace PigeonWatch.Data.Repositories;

public class UserBanRepository(PigeonWatchDbContext db, IUserBanMapper userBanMapper) : IUserBanRepository
{
    public async Task<UserBan?> GetActiveBanAsync(Guid userId, DateTime now, CancellationToken cancellationToken = default)
    {
        UserBanEntity? entity = await ActiveBans(userId, now)
            .AsNoTracking()
            .OrderByDescending(e => e.CreateDate)
            .FirstOrDefaultAsync(cancellationToken);

        return entity is null ? null : userBanMapper.ToUserBan(entity);
    }

    public async Task<bool> IsUserBannedAsync(Guid userId, DateTime now, CancellationToken cancellationToken = default)
    {
        bool banned = await ActiveBans(userId, now).AnyAsync(cancellationToken);

        return banned;
    }

    public async Task<UserBan> BanAsync(Guid userId, DateTime? endsAt, string reason, Guid bannedBy, DateTime now, CancellationToken cancellationToken = default)
    {
        UserAccountEntity user = await db.UserAccounts.FindAsync([userId], cancellationToken)
            ?? throw new InvalidOperationException($"User {userId} does not exist, so it cannot be banned.");
        List<UserBanEntity> activeBans = await ActiveBans(userId, now).ToListAsync(cancellationToken);

        foreach (UserBanEntity activeBan in activeBans)
        {
            activeBan.LiftedAt = now;
            activeBan.LiftedBy = bannedBy;
        }

        UserBanEntity entity = new()
        {
            UserId = userId,
            EndsAt = endsAt,
            Reason = reason,
            BannedBy = bannedBy
        };
        user.SecurityStamp = Guid.NewGuid().ToString("N").ToUpperInvariant();
        user.ConcurrencyStamp = Guid.NewGuid().ToString();
        db.UserBans.Add(entity);
        await db.SaveChangesAsync(cancellationToken);

        return userBanMapper.ToUserBan(entity);
    }

    public async Task<UserBan?> LiftActiveBanAsync(Guid userId, Guid liftedBy, DateTime now, CancellationToken cancellationToken = default)
    {
        List<UserBanEntity> activeBans = await ActiveBans(userId, now)
            .OrderByDescending(e => e.CreateDate)
            .ToListAsync(cancellationToken);

        if (activeBans.Count == 0)
            return null;

        foreach (UserBanEntity activeBan in activeBans)
        {
            activeBan.LiftedAt = now;
            activeBan.LiftedBy = liftedBy;
        }

        await db.SaveChangesAsync(cancellationToken);

        return userBanMapper.ToUserBan(activeBans[0]);
    }

    private IQueryable<UserBanEntity> ActiveBans(Guid userId, DateTime now)
    {
        return db.ActiveUserBans(now).Where(e => e.UserId == userId);
    }
}
