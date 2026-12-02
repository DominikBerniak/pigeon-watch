using PigeonWatch.BusinessObjects;
using PigeonWatch.Data.Entities;

namespace PigeonWatch.Data.Mappers;

public class AdminUserMapper : IAdminUserMapper
{
    AdminUserSummary IAdminUserMapper.ToSummary(UserAccountEntity entity, bool isAdmin, UserBan? activeBan, int warningCount)
    {
        return new AdminUserSummary(
            entity.Id,
            entity.DisplayName,
            isAdmin,
            activeBan is not null,
            activeBan?.EndsAt,
            warningCount);
    }

    AdminUserDetail IAdminUserMapper.ToDetail(UserAccountEntity entity, bool isAdmin, UserBan? activeBan, IReadOnlyList<UserBan> bans, int warningCount, int unacknowledgedWarningCount)
    {
        return new AdminUserDetail(
            entity.Id,
            entity.DisplayName,
            DateTime.SpecifyKind(entity.CreateDate, DateTimeKind.Utc),
            isAdmin,
            activeBan,
            bans,
            warningCount,
            unacknowledgedWarningCount);
    }
}
