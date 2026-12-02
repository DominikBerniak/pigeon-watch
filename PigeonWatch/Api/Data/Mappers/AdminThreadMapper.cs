using PigeonWatch.BusinessObjects;
using PigeonWatch.Data.Entities;

namespace PigeonWatch.Data.Mappers;

public class AdminThreadMapper : IAdminThreadMapper
{
    AdminMessageEntity IAdminThreadMapper.ToMessageEntity(NewAdminMessage message)
    {
        return new()
        {
            ThreadId = message.ThreadId,
            SenderId = message.SenderId,
            Text = message.Text,
            IsWarning = message.IsWarning
        };
    }

    AdminThread IAdminThreadMapper.ToThread(AdminThreadEntity entity, bool hasUnread, int unacknowledgedWarningCount)
    {
        return new AdminThread(
            entity.Id,
            entity.UserId,
            DateTime.SpecifyKind(entity.LastMessageAt, DateTimeKind.Utc),
            hasUnread,
            unacknowledgedWarningCount);
    }

    AdminMessage IAdminThreadMapper.ToMessage(AdminMessageEntity entity, Guid threadUserId)
    {
        return new AdminMessage(
            entity.Id,
            entity.ThreadId,
            entity.SenderId,
            entity.Text,
            DateTime.SpecifyKind(entity.CreateDate, DateTimeKind.Utc),
            entity.SenderId != threadUserId,
            entity.IsWarning,
            entity.AcknowledgedAt is null ? null : DateTime.SpecifyKind(entity.AcknowledgedAt.Value, DateTimeKind.Utc));
    }

    PendingWarning IAdminThreadMapper.ToPendingWarning(AdminMessageEntity entity)
    {
        return new PendingWarning(
            entity.Id,
            entity.Text,
            DateTime.SpecifyKind(entity.CreateDate, DateTimeKind.Utc));
    }

    AdminThreadSummary IAdminThreadMapper.ToSummary(AdminThreadEntity entity, bool hasUnread)
    {
        return new AdminThreadSummary(
            entity.UserId,
            entity.User.DisplayName,
            DateTime.SpecifyKind(entity.LastMessageAt, DateTimeKind.Utc),
            hasUnread);
    }
}
