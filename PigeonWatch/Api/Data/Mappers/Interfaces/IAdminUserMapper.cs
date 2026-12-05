using PigeonWatch.BusinessObjects;
using PigeonWatch.Data.Entities;

namespace PigeonWatch.Data.Mappers;

public interface IAdminUserMapper
{
    internal AdminUserSummary ToSummary(UserAccountEntity entity, bool isAdmin, UserBan? activeBan, int warningCount);
    internal AdminUserDetail ToDetail(UserAccountEntity entity, bool isAdmin, UserBan? activeBan, IReadOnlyList<UserBan> bans, int warningCount, int unacknowledgedWarningCount);
}
