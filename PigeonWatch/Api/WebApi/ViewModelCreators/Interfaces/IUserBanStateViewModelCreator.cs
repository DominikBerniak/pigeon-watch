using PigeonWatch.BusinessObjects;
using PigeonWatch.WebApi.Models;

namespace PigeonWatch.WebApi.ViewModelCreators;

public interface IUserBanStateViewModelCreator
{
    UserBanStateModel Create(UserBan? activeBan);
}
