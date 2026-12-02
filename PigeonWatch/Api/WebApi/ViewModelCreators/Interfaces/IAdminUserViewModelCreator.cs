using PigeonWatch.BusinessObjects;
using PigeonWatch.WebApi.Models;

namespace PigeonWatch.WebApi.ViewModelCreators;

public interface IAdminUserViewModelCreator
{
    AdminUserPageModel CreatePage(AdminUserPage page);
    AdminUserModel CreateUser(AdminUserDetail user);
}
