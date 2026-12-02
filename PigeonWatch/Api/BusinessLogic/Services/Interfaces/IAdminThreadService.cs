using PigeonWatch.BusinessObjects;

namespace PigeonWatch.BusinessLogic.Services;

public interface IAdminThreadService
{
    Task<AdminMessageResult> PostAsAdminAsync(Guid adminId, bool isAdmin, Guid targetId, string text, bool isWarning, CancellationToken cancellationToken = default);
    Task<AdminMessagePageResult> ListForAdminAsync(bool isAdmin, Guid targetId, int page, CancellationToken cancellationToken = default);
    Task<AdminThreadReadResult> MarkReadAsAdminAsync(bool isAdmin, Guid targetId, DateTime seenAt, CancellationToken cancellationToken = default);
    Task<AdminThreadResult> GetThreadAsync(Guid userId, CancellationToken cancellationToken = default);
    Task<AdminMessagePageResult> ListMessagesAsync(Guid userId, int page, CancellationToken cancellationToken = default);
    Task<AdminMessageResult> ReplyAsync(Guid userId, string text, CancellationToken cancellationToken = default);
    Task<AdminThreadReadResult> MarkReadAsync(Guid userId, DateTime seenAt, CancellationToken cancellationToken = default);
    Task<AdminMessageResult> AcknowledgeAsync(Guid userId, Guid messageId, CancellationToken cancellationToken = default);
    Task<PendingWarning?> GetPendingWarningAsync(Guid userId, CancellationToken cancellationToken = default);
    Task<int> CountUnreadMessagesAsync(Guid userId, bool isAdmin, CancellationToken cancellationToken = default);
    Task<AdminThreadPageResult> ListForAdminsAsync(Guid adminId, bool isAdmin, int page, CancellationToken cancellationToken = default);
}
