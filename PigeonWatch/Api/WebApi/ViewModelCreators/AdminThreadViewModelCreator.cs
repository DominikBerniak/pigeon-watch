using PigeonWatch.BusinessObjects;
using PigeonWatch.WebApi.Models;

namespace PigeonWatch.WebApi.ViewModelCreators;

public class AdminThreadViewModelCreator : IAdminThreadViewModelCreator
{
    public AdminThreadModel CreateThread(AdminThread thread)
    {
        return new()
        {
            Id = thread.Id,
            LastMessageAt = thread.LastMessageAt,
            HasUnread = thread.HasUnread,
            UnacknowledgedWarningCount = thread.UnacknowledgedWarningCount
        };
    }

    public AdminMessageModel CreateMessage(AdminMessage message)
    {
        return new()
        {
            Id = message.Id,
            Text = message.Text,
            CreatedAt = message.CreatedAt,
            IsFromAdmin = message.IsFromAdmin,
            IsWarning = message.IsWarning,
            AcknowledgedAt = message.AcknowledgedAt
        };
    }

    public AdminMessagePageModel CreateMessagePage(AdminMessagePage page)
    {
        return new()
        {
            Items = page.Items.Select(CreateMessage).ToList(),
            TotalCount = page.TotalCount
        };
    }
}
