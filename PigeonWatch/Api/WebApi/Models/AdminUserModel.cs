namespace PigeonWatch.WebApi.Models;

public sealed class AdminUserModel
{
    public required Guid Id { get; init; }

    public required string DisplayName { get; init; }

    public required DateTime CreatedAt { get; init; }

    public required bool IsAdmin { get; init; }

    public required UserBanStateModel? ActiveBan { get; init; }

    public required IReadOnlyList<UserBanHistoryModel> Bans { get; init; }

    public required int WarningCount { get; init; }

    public required int UnacknowledgedWarningCount { get; init; }
}
