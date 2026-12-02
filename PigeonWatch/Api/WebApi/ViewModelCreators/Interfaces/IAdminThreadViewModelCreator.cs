using PigeonWatch.BusinessObjects;
using PigeonWatch.WebApi.Models;

namespace PigeonWatch.WebApi.ViewModelCreators;

public interface IAdminThreadViewModelCreator
{
    AdminThreadModel CreateThread(AdminThread thread);
    AdminMessageModel CreateMessage(AdminMessage message);
    AdminMessagePageModel CreateMessagePage(AdminMessagePage page);
    AdminThreadPageModel CreateThreadPage(AdminThreadPage page);
}
