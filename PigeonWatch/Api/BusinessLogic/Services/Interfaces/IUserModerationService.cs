using PigeonWatch.BusinessObjects;

namespace PigeonWatch.BusinessLogic.Services;

public interface IUserModerationService
{
    Task<UserBanResult> BanAsync(Guid adminId, bool isAdmin, Guid targetId, DateTime? endsAt, string reason, CancellationToken cancellationToken = default);
    Task<UserBanResult> UnbanAsync(Guid adminId, bool isAdmin, Guid targetId, CancellationToken cancellationToken = default);
    Task<bool> IsBannedAsync(Guid userId, CancellationToken cancellationToken = default);
    Task<UserBan?> GetActiveBanAsync(Guid userId, CancellationToken cancellationToken = default);
    Task<AdminUserPageResult> SearchUsersAsync(bool isAdmin, string? query, int page, int pageSize, CancellationToken cancellationToken = default);
    Task<AdminUserDetailResult> GetUserAsync(bool isAdmin, Guid userId, CancellationToken cancellationToken = default);
}
