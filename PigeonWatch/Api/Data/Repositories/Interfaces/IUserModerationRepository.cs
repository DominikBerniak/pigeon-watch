using PigeonWatch.BusinessObjects;

namespace PigeonWatch.Data.Repositories;

public interface IUserModerationRepository
{
    Task<ModerationTarget?> GetTargetAsync(Guid userId, CancellationToken cancellationToken = default);
    Task RotateSecurityStampAsync(Guid userId, CancellationToken cancellationToken = default);
}
