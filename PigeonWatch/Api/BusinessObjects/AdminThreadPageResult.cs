namespace PigeonWatch.BusinessObjects;

public sealed record AdminThreadPageResult(bool Succeeded, IReadOnlyList<ModerationError> Errors, AdminThreadPage Page)
{
    public static AdminThreadPageResult Success(AdminThreadPage page)
    {
        return new(true, [], page);
    }

    public static AdminThreadPageResult Failure(IReadOnlyList<ModerationError> errors)
    {
        return new(false, errors, new AdminThreadPage([], 0));
    }
}
