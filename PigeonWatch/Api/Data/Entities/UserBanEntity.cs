using System.ComponentModel.DataAnnotations;
using PigeonWatch.BusinessObjects;

namespace PigeonWatch.Data.Entities;

internal class UserBanEntity : AuditableEntity
{
    public Guid UserId { get; set; }

    public DateTime? EndsAt { get; set; }

    [MaxLength(ModerationRules.BanReasonMaxLength)]
    public string Reason { get; set; } = string.Empty;

    public Guid BannedBy { get; set; }

    public DateTime? LiftedAt { get; set; }

    public Guid? LiftedBy { get; set; }
}
