namespace PigeonWatch.BusinessObjects;

public sealed record AdminUserPage(IReadOnlyList<AdminUserSummary> Items, int TotalCount);
