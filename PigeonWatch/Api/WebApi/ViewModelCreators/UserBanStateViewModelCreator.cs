using PigeonWatch.BusinessObjects;
using PigeonWatch.WebApi.Models;

namespace PigeonWatch.WebApi.ViewModelCreators;

public class UserBanStateViewModelCreator : IUserBanStateViewModelCreator
{
    public UserBanStateModel Create(UserBan? activeBan)
    {
        return new()
        {
            IsBanned = activeBan is not null,
            EndsAt = activeBan?.EndsAt,
            Reason = activeBan?.Reason,
            BannedAt = activeBan?.CreatedAt
        };
    }
}
