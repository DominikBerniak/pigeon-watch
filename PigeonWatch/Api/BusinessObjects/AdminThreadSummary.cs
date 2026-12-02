namespace PigeonWatch.BusinessObjects;

public sealed record AdminThreadSummary(Guid UserId, string DisplayName, DateTime LastMessageAt, bool HasUnread);
