namespace PigeonWatch.BusinessObjects;

public sealed record AdminThreadReadResult(bool Succeeded, IReadOnlyList<ModerationError> Errors)
{
    public static AdminThreadReadResult Success()
    {
        return new(true, []);
    }

    public static AdminThreadReadResult Failure(IReadOnlyList<ModerationError> errors)
    {
        return new(false, errors);
    }
}
