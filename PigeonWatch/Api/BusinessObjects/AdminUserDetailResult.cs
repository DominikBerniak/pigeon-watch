namespace PigeonWatch.BusinessObjects;

public sealed record AdminUserDetailResult(bool Succeeded, IReadOnlyList<ModerationError> Errors, AdminUserDetail? User)
{
    public static AdminUserDetailResult Success(AdminUserDetail user)
    {
        return new(true, [], user);
    }

    public static AdminUserDetailResult Failure(IReadOnlyList<ModerationError> errors)
    {
        return new(false, errors, null);
    }
}
