namespace PigeonWatch.WebApi.Models;

public sealed class AdminThreadListItemModel
{
    public required Guid UserId { get; init; }

    public required string DisplayName { get; init; }

    public required DateTime LastMessageAt { get; init; }

    public required bool HasUnread { get; init; }
}
