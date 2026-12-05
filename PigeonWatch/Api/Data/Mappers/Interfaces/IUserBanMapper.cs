using PigeonWatch.BusinessObjects;
using PigeonWatch.Data.Entities;

namespace PigeonWatch.Data.Mappers;

public interface IUserBanMapper
{
    internal UserBan ToUserBan(UserBanEntity entity);
}
