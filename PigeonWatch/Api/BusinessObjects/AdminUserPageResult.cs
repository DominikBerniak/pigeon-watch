namespace PigeonWatch.BusinessObjects;

public sealed record AdminUserPageResult(bool Succeeded, IReadOnlyList<ModerationError> Errors, AdminUserPage Page)
{
    public static AdminUserPageResult Success(AdminUserPage page)
    {
        return new(true, [], page);
    }

    public static AdminUserPageResult Failure(IReadOnlyList<ModerationError> errors)
    {
        return new(false, errors, new AdminUserPage([], 0));
    }
}
