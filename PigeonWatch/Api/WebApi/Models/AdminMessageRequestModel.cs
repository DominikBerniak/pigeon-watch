using System.ComponentModel.DataAnnotations;
using PigeonWatch.BusinessObjects;

namespace PigeonWatch.WebApi.Models;

public sealed class AdminMessageRequestModel
{
    [Required(AllowEmptyStrings = true)]
    [MaxLength(AdminMessageRules.TextMaxLength)]
    public required string Text { get; init; }

    public bool IsWarning { get; init; }
}
