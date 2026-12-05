namespace PigeonWatch.BusinessObjects;

public sealed record AdminMessagePageResult(bool Succeeded, IReadOnlyList<ModerationError> Errors, AdminMessagePage Page)
{
    public static AdminMessagePageResult Success(AdminMessagePage page)
    {
        return new(true, [], page);
    }

    public static AdminMessagePageResult Failure(IReadOnlyList<ModerationError> errors)
    {
        return new(false, errors, new AdminMessagePage([], 0));
    }
}
