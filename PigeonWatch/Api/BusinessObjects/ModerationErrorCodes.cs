namespace PigeonWatch.BusinessObjects;

public static class ModerationErrorCodes
{
    public const string NotAdmin = SightingErrorCodes.NotAdmin;
    public const string UserNotFound = "UserNotFound";
    public const string CannotModerateAdmin = "CannotModerateAdmin";
    public const string CannotModerateSelf = "CannotModerateSelf";
    public const string BanReasonRequired = "BanReasonRequired";
    public const string BanEndInPast = "BanEndInPast";
    public const string AccountBanned = "AccountBanned";
}
