using PigeonWatch.BusinessObjects;
using PigeonWatch.WebApi.Models;

namespace PigeonWatch.WebApi.ViewModelCreators;

public class GeneralConfigurationViewModelCreator : IGeneralConfigurationViewModelCreator
{
    public GeneralConfigurationModel Create(CurrentUser currentUser, IReadOnlyList<string> roles, PendingWarning? pendingWarning)
    {
        return new()
        {
            CurrentUser = new CurrentUserModel
            {
                Id = currentUser.Id,
                Email = currentUser.Email,
                DisplayName = currentUser.DisplayName,
                Roles = roles
            },
            PendingWarning = pendingWarning is null
                ? null
                : new PendingWarningModel
                {
                    Id = pendingWarning.Id,
                    Text = pendingWarning.Text,
                    CreatedAt = pendingWarning.CreatedAt
                }
        };
    }
}
