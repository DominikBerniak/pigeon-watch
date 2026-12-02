using System.Reflection;
using PigeonWatch.BusinessObjects;
using PigeonWatch.WebApi.Models;
using PigeonWatch.WebApi.ViewModelCreators;

namespace PigeonWatch.UnitTests;

public class SightingCommentViewModelCreatorTests
{
    private static readonly DateTime createdAt = new(2026, 11, 7, 12, 0, 0, DateTimeKind.Utc);

    private readonly SightingCommentViewModelCreator creator = new();
    private readonly Guid authorId = Guid.NewGuid();

    [Fact]
    public void Create_maps_a_live_comment_and_marks_it_as_mine_for_its_author()
    {
        SightingComment comment = Comment(editedAt: createdAt.AddMinutes(5));

        SightingCommentModel mine = creator.Create(comment, authorId, false);
        SightingCommentModel other = creator.Create(comment, Guid.NewGuid(), false);

        Assert.Equal(comment.Id, mine.Id);
        Assert.Equal("Seen near the fountain", mine.Text);
        Assert.Equal("Pidgey", mine.AuthorDisplayName);
        Assert.Equal(createdAt, mine.CreatedAt);
        Assert.Equal(createdAt.AddMinutes(5), mine.EditedAt);
        Assert.False(mine.IsDeleted);
        Assert.True(mine.IsMine);
        Assert.False(other.IsMine);
    }

    [Fact]
    public void Create_blanks_a_deleted_comment_into_a_placeholder_even_for_its_author()
    {
        SightingComment comment = Comment(editedAt: createdAt.AddMinutes(5), deletedAt: createdAt.AddMinutes(10));

        SightingCommentModel model = creator.Create(comment, authorId, true);

        Assert.Equal(comment.Id, model.Id);
        Assert.Null(model.Text);
        Assert.Null(model.AuthorDisplayName);
        Assert.Null(model.AuthorId);
        Assert.Null(model.EditedAt);
        Assert.Equal(createdAt, model.CreatedAt);
        Assert.True(model.IsDeleted);
        Assert.False(model.IsMine);
    }

    [Fact]
    public void CreatePage_maps_every_item_in_order_and_keeps_the_total_count()
    {
        SightingComment live = Comment();
        SightingComment deleted = Comment(deletedAt: createdAt.AddMinutes(1));

        SightingCommentPageModel model = creator.CreatePage(new SightingCommentPage([live, deleted], 42), authorId, true);

        Assert.Equal([live.Id, deleted.Id], model.Items.Select(item => item.Id));
        Assert.Equal([false, true], model.Items.Select(item => item.IsDeleted));
        Assert.Equal(new Guid?[] { authorId, null }, model.Items.Select(item => item.AuthorId));
        Assert.Equal(42, model.TotalCount);
    }

    [Fact]
    public void Comment_model_exposes_only_a_nullable_author_id_and_no_email_or_audit_column()
    {
        PropertyInfo[] properties = typeof(SightingCommentModel).GetProperties();

        Assert.Equal(typeof(Guid?), typeof(SightingCommentModel).GetProperty(nameof(SightingCommentModel.AuthorId))!.PropertyType);
        Assert.DoesNotContain(properties, property => property.Name.Contains("Email", StringComparison.OrdinalIgnoreCase));
        Assert.DoesNotContain(properties, property => property.Name.Contains("User", StringComparison.OrdinalIgnoreCase));
        Assert.DoesNotContain(properties, property => property.Name.Contains("SightingId", StringComparison.OrdinalIgnoreCase));
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public void Create_fills_the_author_id_only_for_an_admin_even_on_the_admins_own_comment(bool currentUserIsAdmin)
    {
        SightingComment comment = Comment();

        SightingCommentModel asAuthor = creator.Create(comment, authorId, currentUserIsAdmin);
        SightingCommentModel asOther = creator.Create(comment, Guid.NewGuid(), currentUserIsAdmin);
        SightingCommentPageModel page = creator.CreatePage(new SightingCommentPage([comment], 1), Guid.NewGuid(), currentUserIsAdmin);
        Guid? expected = currentUserIsAdmin ? authorId : null;

        Assert.Equal(expected, asAuthor.AuthorId);
        Assert.Equal(expected, asOther.AuthorId);
        Assert.Equal(expected, Assert.Single(page.Items).AuthorId);
    }

    private SightingComment Comment(DateTime? editedAt = null, DateTime? deletedAt = null)
    {
        return new(Guid.NewGuid(), Guid.NewGuid(), authorId, "Pidgey", "Seen near the fountain", createdAt, editedAt, deletedAt);
    }
}
