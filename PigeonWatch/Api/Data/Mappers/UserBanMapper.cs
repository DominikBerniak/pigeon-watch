using PigeonWatch.BusinessObjects;
using PigeonWatch.Data.Entities;

namespace PigeonWatch.Data.Mappers;

public class UserBanMapper : IUserBanMapper
{
    UserBan IUserBanMapper.ToUserBan(UserBanEntity entity)
    {
        return new UserBan(
            entity.Id,
            entity.UserId,
            entity.EndsAt is null ? null : DateTime.SpecifyKind(entity.EndsAt.Value, DateTimeKind.Utc),
            entity.Reason,
            DateTime.SpecifyKind(entity.CreateDate, DateTimeKind.Utc),
            entity.BannedBy,
            entity.LiftedAt is null ? null : DateTime.SpecifyKind(entity.LiftedAt.Value, DateTimeKind.Utc));
    }
}
