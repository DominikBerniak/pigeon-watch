namespace PigeonWatch.WebApi.Models;

public sealed class PendingWarningModel
{
    public required Guid Id { get; init; }

    public required string Text { get; init; }

    public required DateTime CreatedAt { get; init; }
}
