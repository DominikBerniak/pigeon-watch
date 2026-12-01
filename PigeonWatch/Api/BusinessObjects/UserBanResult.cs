namespace PigeonWatch.BusinessObjects;

public sealed record UserBanResult(bool Succeeded, IReadOnlyList<ModerationError> Errors, UserBan? ActiveBan)
{
    public static UserBanResult Success(UserBan? activeBan)
    {
        return new(true, [], activeBan);
    }

    public static UserBanResult Failure(IReadOnlyList<ModerationError> errors)
    {
        return new(false, errors, null);
    }
}
