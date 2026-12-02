using PigeonWatch.BusinessObjects;

namespace PigeonWatch.Data.Repositories;

public interface IAdminThreadRepository
{
    Task<AdminThread?> GetThreadForUserAsync(Guid userId, CancellationToken cancellationToken = default);
    Task<AdminMessage?> PostAsAdminAsync(Guid userId, Guid adminId, string text, bool isWarning, DateTime now, CancellationToken cancellationToken = default);
    Task<AdminMessage?> ReplyAsUserAsync(Guid userId, string text, DateTime now, CancellationToken cancellationToken = default);
    Task<AdminMessagePage?> ListMessagesAsync(Guid userId, int page, int pageSize, CancellationToken cancellationToken = default);
    Task<bool> MarkUserReadAsync(Guid userId, DateTime seenAt, DateTime now, CancellationToken cancellationToken = default);
    Task<bool> MarkAdminReadAsync(Guid userId, DateTime seenAt, DateTime now, CancellationToken cancellationToken = default);
    Task<AdminMessage?> GetMessageForUserAsync(Guid userId, Guid messageId, CancellationToken cancellationToken = default);
    Task<AdminMessage?> AcknowledgeAsync(Guid userId, Guid messageId, DateTime now, CancellationToken cancellationToken = default);
    Task<PendingWarning?> GetPendingWarningAsync(Guid userId, CancellationToken cancellationToken = default);
    Task<int> CountUnreadForUserAsync(Guid userId, CancellationToken cancellationToken = default);
    Task<int> CountUnreadForAdminsAsync(Guid excludedUserId, CancellationToken cancellationToken = default);
    Task<AdminThreadPage> ListForAdminsAsync(Guid excludedUserId, int page, int pageSize, CancellationToken cancellationToken = default);
}
