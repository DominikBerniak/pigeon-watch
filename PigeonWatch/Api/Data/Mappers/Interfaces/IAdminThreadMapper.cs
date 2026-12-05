using PigeonWatch.BusinessObjects;
using PigeonWatch.Data.Entities;

namespace PigeonWatch.Data.Mappers;

public interface IAdminThreadMapper
{
    internal AdminMessageEntity ToMessageEntity(NewAdminMessage message);
    internal AdminThread ToThread(AdminThreadEntity entity, bool hasUnread, int unacknowledgedWarningCount);
    internal AdminMessage ToMessage(AdminMessageEntity entity, Guid threadUserId);
    internal PendingWarning ToPendingWarning(AdminMessageEntity entity);
    internal AdminThreadSummary ToSummary(AdminThreadEntity entity, bool hasUnread);
}
