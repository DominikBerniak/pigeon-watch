namespace PigeonWatch.BusinessObjects;

public sealed record UserBan(Guid Id, Guid UserId, DateTime? EndsAt, string Reason, DateTime CreatedAt, Guid BannedBy, DateTime? LiftedAt);
