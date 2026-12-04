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
    public const string AdminThreadNotFound = "AdminThreadNotFound";
    public const string MessageNotFound = "MessageNotFound";
    public const string NotAWarning = "NotAWarning";
    public const string MessageTextRequired = SightingMessageErrorCodes.MessageTextRequired;
    public const string MessageTextTooLong = SightingMessageErrorCodes.MessageTextTooLong;
    public const string InvalidPage = SightingErrorCodes.InvalidPage;
    public const string InvalidPageSize = SightingErrorCodes.InvalidPageSize;
    public const string SenderNotFound = SightingMessageErrorCodes.SenderNotFound;
}
