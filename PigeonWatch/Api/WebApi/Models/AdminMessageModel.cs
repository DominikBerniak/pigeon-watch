namespace PigeonWatch.WebApi.Models;

public sealed class AdminMessageModel
{
    public required Guid Id { get; init; }

    public required string Text { get; init; }

    public required DateTime CreatedAt { get; init; }

    public required bool IsFromAdmin { get; init; }

    public required bool IsWarning { get; init; }

    public required DateTime? AcknowledgedAt { get; init; }
}
