namespace PigeonWatch.BusinessObjects;

public sealed record AdminThreadPage(IReadOnlyList<AdminThreadSummary> Items, int TotalCount);
