namespace PigeonWatch.WebApi.Models;

public sealed class AdminThreadPageModel
{
    public required IReadOnlyList<AdminThreadListItemModel> Items { get; init; }

    public required int TotalCount { get; init; }
}
