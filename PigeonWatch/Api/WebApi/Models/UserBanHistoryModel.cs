namespace PigeonWatch.WebApi.Models;

public sealed class UserBanHistoryModel
{
    public required Guid Id { get; init; }

    public required DateTime BannedAt { get; init; }

    public required DateTime? EndsAt { get; init; }

    public required string Reason { get; init; }

    public required DateTime? LiftedAt { get; init; }
}
