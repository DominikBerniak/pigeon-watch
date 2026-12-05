namespace PigeonWatch.BusinessObjects;

public sealed record AdminMessageResult(bool Succeeded, IReadOnlyList<ModerationError> Errors, AdminMessage? Message)
{
    public static AdminMessageResult Success(AdminMessage message)
    {
        return new(true, [], message);
    }

    public static AdminMessageResult Failure(IReadOnlyList<ModerationError> errors)
    {
        return new(false, errors, null);
    }
}
