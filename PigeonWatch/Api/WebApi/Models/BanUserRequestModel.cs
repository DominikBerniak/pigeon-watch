using System.ComponentModel.DataAnnotations;
using PigeonWatch.BusinessObjects;

namespace PigeonWatch.WebApi.Models;

public sealed class BanUserRequestModel
{
    public DateTimeOffset? EndsAt { get; init; }

    [Required(AllowEmptyStrings = true)]
    [MaxLength(ModerationRules.BanReasonMaxLength)]
    public required string Reason { get; init; }
}
