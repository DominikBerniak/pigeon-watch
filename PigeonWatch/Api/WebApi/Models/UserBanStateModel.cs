namespace PigeonWatch.WebApi.Models;

public sealed class UserBanStateModel
{
    public required bool IsBanned { get; init; }

    public required DateTime? EndsAt { get; init; }

    public required string? Reason { get; init; }

    public required DateTime? BannedAt { get; init; }
}
