namespace PigeonWatch.Data.Entities;

internal class AdminThreadEntity : AuditableEntity
{
    public Guid UserId { get; set; }

    public UserAccountEntity User { get; set; } = null!;

    public DateTime LastMessageAt { get; set; }

    public DateTime? UserLastReadAt { get; set; }

    public DateTime? AdminLastReadAt { get; set; }

    public List<AdminMessageEntity> Messages { get; set; } = [];
}
