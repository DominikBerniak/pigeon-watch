namespace PigeonWatch.WebApi.Models;

public sealed class GeneralConfigurationModel
{
    public required CurrentUserModel CurrentUser { get; init; }

    public required PendingWarningModel? PendingWarning { get; init; }
}
