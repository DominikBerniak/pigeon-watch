namespace PigeonWatch.BusinessObjects;

public sealed record PendingWarning(Guid Id, string Text, DateTime CreatedAt);
