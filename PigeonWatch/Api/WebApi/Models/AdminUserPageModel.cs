namespace PigeonWatch.WebApi.Models;

public sealed class AdminUserPageModel
{
    public required IReadOnlyList<AdminUserListItemModel> Items { get; init; }

    public required int TotalCount { get; init; }
}
