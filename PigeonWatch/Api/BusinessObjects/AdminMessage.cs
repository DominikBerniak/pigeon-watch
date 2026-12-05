namespace PigeonWatch.BusinessObjects;

public sealed record AdminMessage(
    Guid Id,
    Guid ThreadId,
    Guid SenderId,
    string Text,
    DateTime CreatedAt,
    bool IsFromAdmin,
    bool IsWarning,
    DateTime? AcknowledgedAt);
