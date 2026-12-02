namespace PigeonWatch.BusinessObjects;

public sealed record AdminThread(
    Guid Id,
    Guid UserId,
    DateTime LastMessageAt,
    bool HasUnread,
    int UnacknowledgedWarningCount);
