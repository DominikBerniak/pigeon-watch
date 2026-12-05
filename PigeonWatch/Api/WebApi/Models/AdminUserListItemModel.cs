namespace PigeonWatch.WebApi.Models;

public sealed class AdminUserListItemModel
{
    public required Guid Id { get; init; }

    public required string DisplayName { get; init; }

    public required bool IsAdmin { get; init; }

    public required bool IsBanned { get; init; }

    public required DateTime? BanEndsAt { get; init; }

    public required int WarningCount { get; init; }
}
