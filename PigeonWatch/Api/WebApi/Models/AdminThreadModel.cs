namespace PigeonWatch.WebApi.Models;

public sealed class AdminThreadModel
{
    public required Guid Id { get; init; }

    public required DateTime LastMessageAt { get; init; }

    public required bool HasUnread { get; init; }

    public required int UnacknowledgedWarningCount { get; init; }
}
