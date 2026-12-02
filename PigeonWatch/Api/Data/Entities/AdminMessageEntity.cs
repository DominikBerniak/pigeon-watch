using System.ComponentModel.DataAnnotations;
using PigeonWatch.BusinessObjects;

namespace PigeonWatch.Data.Entities;

internal class AdminMessageEntity : AuditableEntity
{
    public Guid ThreadId { get; set; }

    public AdminThreadEntity Thread { get; set; } = null!;

    public Guid SenderId { get; set; }

    [MaxLength(AdminMessageRules.TextMaxLength)]
    public string Text { get; set; } = string.Empty;

    public bool IsWarning { get; set; }

    public DateTime? AcknowledgedAt { get; set; }
}
