namespace PigeonWatch.BusinessObjects;

public sealed record NewAdminMessage(Guid ThreadId, Guid SenderId, string Text, bool IsWarning);
