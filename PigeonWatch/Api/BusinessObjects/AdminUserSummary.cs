namespace PigeonWatch.BusinessObjects;

public sealed record AdminUserSummary(
    Guid Id,
    string DisplayName,
    bool IsAdmin,
    bool IsBanned,
    DateTime? BanEndsAt,
    int WarningCount);
