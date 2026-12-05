using PigeonWatch.BusinessObjects;
using PigeonWatch.WebApi.Models;

namespace PigeonWatch.WebApi.ViewModelCreators;

public class AdminUserViewModelCreator(IUserBanStateViewModelCreator userBanStateViewModelCreator) : IAdminUserViewModelCreator
{
    public AdminUserPageModel CreatePage(AdminUserPage page)
    {
        return new()
        {
            Items = page.Items
                .Select(user => new AdminUserListItemModel
                {
                    Id = user.Id,
                    DisplayName = user.DisplayName,
                    IsAdmin = user.IsAdmin,
                    IsBanned = user.IsBanned,
                    BanEndsAt = user.BanEndsAt,
                    WarningCount = user.WarningCount
                })
                .ToList(),
            TotalCount = page.TotalCount
        };
    }

    public AdminUserModel CreateUser(AdminUserDetail user)
    {
        return new()
        {
            Id = user.Id,
            DisplayName = user.DisplayName,
            CreatedAt = user.CreatedAt,
            IsAdmin = user.IsAdmin,
            ActiveBan = user.ActiveBan is null ? null : userBanStateViewModelCreator.Create(user.ActiveBan),
            Bans = user.Bans
                .Select(ban => new UserBanHistoryModel
                {
                    Id = ban.Id,
                    BannedAt = ban.CreatedAt,
                    EndsAt = ban.EndsAt,
                    Reason = ban.Reason,
                    LiftedAt = ban.LiftedAt
                })
                .ToList(),
            WarningCount = user.WarningCount,
            UnacknowledgedWarningCount = user.UnacknowledgedWarningCount
        };
    }
}
