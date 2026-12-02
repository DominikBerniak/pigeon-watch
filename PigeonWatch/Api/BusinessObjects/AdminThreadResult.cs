namespace PigeonWatch.BusinessObjects;

public sealed record AdminThreadResult(bool Succeeded, IReadOnlyList<ModerationError> Errors, AdminThread? Thread)
{
    public static AdminThreadResult Success(AdminThread thread)
    {
        return new(true, [], thread);
    }

    public static AdminThreadResult Failure(IReadOnlyList<ModerationError> errors)
    {
        return new(false, errors, null);
    }
}
