namespace PigeonWatch.BusinessObjects;

public sealed record AdminUserDetail(
    Guid Id,
    string DisplayName,
    DateTime CreatedAt,
    bool IsAdmin,
    UserBan? ActiveBan,
    IReadOnlyList<UserBan> Bans,
    int WarningCount,
    int UnacknowledgedWarningCount);
