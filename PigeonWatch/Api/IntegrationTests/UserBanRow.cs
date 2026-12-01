namespace PigeonWatch.IntegrationTests;

public sealed record UserBanRow(string Reason, bool IsLifted, Guid BannedBy, Guid? LiftedBy);
