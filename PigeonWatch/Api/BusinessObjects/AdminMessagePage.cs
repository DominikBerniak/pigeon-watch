namespace PigeonWatch.BusinessObjects;

public sealed record AdminMessagePage(IReadOnlyList<AdminMessage> Items, int TotalCount);
