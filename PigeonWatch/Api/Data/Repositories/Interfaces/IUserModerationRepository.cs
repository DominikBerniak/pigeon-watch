using PigeonWatch.BusinessObjects;

namespace PigeonWatch.Data.Repositories;

public interface IUserModerationRepository
{
    Task<ModerationTarget?> GetTargetAsync(Guid userId, CancellationToken cancellationToken = default);
    Task RotateSecurityStampAsync(Guid userId, CancellationToken cancellationToken = default);
    Task<AdminUserPage> SearchUsersAsync(string? query, int page, int pageSize, DateTime now, CancellationToken cancellationToken = default);
    Task<AdminUserDetail?> GetUserAsync(Guid userId, DateTime now, CancellationToken cancellationToken = default);
}
