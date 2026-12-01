using PigeonWatch.BusinessObjects;

namespace PigeonWatch.Data.Repositories;

public interface IUserBanRepository
{
    Task<UserBan?> GetActiveBanAsync(Guid userId, DateTime now, CancellationToken cancellationToken = default);
    Task<bool> IsUserBannedAsync(Guid userId, DateTime now, CancellationToken cancellationToken = default);
    Task<UserBan> BanAsync(Guid userId, DateTime? endsAt, string reason, Guid bannedBy, DateTime now, CancellationToken cancellationToken = default);
    Task<UserBan?> LiftActiveBanAsync(Guid userId, Guid liftedBy, DateTime now, CancellationToken cancellationToken = default);
}
