namespace PigeonWatch.WebApi.Models;

public sealed class AdminMessagePageModel
{
    public required IReadOnlyList<AdminMessageModel> Items { get; init; }

    public required int TotalCount { get; init; }
}
