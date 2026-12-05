using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Identity;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging.Abstractions;
using PigeonWatch.BusinessObjects;
using PigeonWatch.Data;
using PigeonWatch.Data.Auditing;
using PigeonWatch.Data.Entities;
using PigeonWatch.Data.Identity;
using PigeonWatch.Data.Mappers;
using PigeonWatch.Data.Repositories;

namespace PigeonWatch.UnitTests;

public sealed class AdminThreadRepositoryTests : IDisposable
{
    private readonly SqliteConnection connection = new("DataSource=:memory:");
    private readonly UpperInvariantLookupNormalizer normalizer = new();
    private readonly ManualTimeProvider timeProvider = new(new DateTimeOffset(2026, 12, 2, 12, 0, 0, TimeSpan.Zero));
    private readonly CancellationToken cancellationToken = TestContext.Current.CancellationToken;

    public AdminThreadRepositoryTests()
    {
        connection.Open();
        using PigeonWatchDbContext db = CreateContext();
        db.Database.EnsureCreated();
    }

    [Fact]
    public async Task The_first_admin_post_creates_one_thread_and_later_posts_append_to_it()
    {
        Guid adminId = await CreateUserAsync("admin@example.com", "Admin");
        Guid otherAdminId = await CreateUserAsync("other.admin@example.com", "OtherAdmin");
        Guid memberId = await CreateUserAsync("member@example.com", "Bob");

        AdminMessage? first = await PostAsync(memberId, adminId, "First", false);
        Advance();
        AdminMessage? second = await PostAsync(memberId, otherAdminId, "Second", true);
        AdminThread? thread = await GetThreadAsync(memberId);

        Assert.NotNull(first);
        Assert.NotNull(second);
        Assert.Equal(first.ThreadId, second.ThreadId);
        Assert.True(first.IsFromAdmin);
        Assert.True(second.IsFromAdmin);
        Assert.False(first.IsWarning);
        Assert.True(second.IsWarning);
        Assert.Equal(DateTimeKind.Utc, first.CreatedAt.Kind);
        Assert.NotNull(thread);
        Assert.Equal(first.ThreadId, thread.Id);
        Assert.Equal(memberId, thread.UserId);
        Assert.Equal(timeProvider.UtcNow.UtcDateTime, thread.LastMessageAt);
        Assert.Equal(1, await CountThreadsAsync());
    }

    [Fact]
    public async Task An_admin_post_from_a_missing_account_writes_nothing()
    {
        Guid memberId = await CreateUserAsync("member@example.com", "Bob");

        AdminMessage? message = await PostAsync(memberId, Guid.NewGuid(), "Hello", false);

        Assert.Null(message);
        Assert.Equal(0, await CountThreadsAsync());
    }

    [Fact]
    public async Task A_message_is_from_the_admin_when_its_sender_is_not_the_threads_user()
    {
        Guid adminId = await CreateUserAsync("admin@example.com", "Admin");
        Guid memberId = await CreateUserAsync("member@example.com", "Bob");
        await PostAsync(memberId, adminId, "Hello", false);
        Advance();

        AdminMessage? reply = await ReplyAsync(memberId, "Hi");
        AdminMessagePage? page = await ListAsync(memberId, 1);

        Assert.NotNull(reply);
        Assert.False(reply.IsFromAdmin);
        Assert.False(reply.IsWarning);
        Assert.NotNull(page);
        Assert.Equal([false, true], page.Items.Select(item => item.IsFromAdmin));
    }

    [Fact]
    public async Task A_member_without_a_thread_cannot_reply_list_or_mark_read()
    {
        Guid memberId = await CreateUserAsync("member@example.com", "Bob");

        Assert.Null(await ReplyAsync(memberId, "Hello"));
        Assert.Null(await ListAsync(memberId, 1));
        Assert.Null(await GetThreadAsync(memberId));
        Assert.False(await MarkUserReadAsync(memberId, timeProvider.UtcNow.UtcDateTime));
        Assert.False(await MarkAdminReadAsync(memberId, timeProvider.UtcNow.UtcDateTime));
        Assert.Equal(0, await CountThreadsAsync());
    }

    [Fact]
    public async Task The_user_side_counts_admin_messages_newer_than_the_user_marker_and_never_the_users_own()
    {
        Guid adminId = await CreateUserAsync("admin@example.com", "Admin");
        Guid memberId = await CreateUserAsync("member@example.com", "Bob");
        AdminMessage? first = await PostAsync(memberId, adminId, "First", false);
        Advance();
        await PostAsync(memberId, adminId, "Second", true);
        Advance();
        await ReplyAsync(memberId, "Reply");

        int before = await CountUnreadForUserAsync(memberId);
        bool hasUnreadBefore = (await GetThreadAsync(memberId))!.HasUnread;
        await MarkUserReadAsync(memberId, first!.CreatedAt);
        int afterFirst = await CountUnreadForUserAsync(memberId);
        await MarkUserReadAsync(memberId, timeProvider.UtcNow.UtcDateTime.AddHours(1));
        int afterAll = await CountUnreadForUserAsync(memberId);
        await MarkUserReadAsync(memberId, first.CreatedAt);
        int afterLowering = await CountUnreadForUserAsync(memberId);
        bool hasUnreadAfter = (await GetThreadAsync(memberId))!.HasUnread;

        Assert.Equal(2, before);
        Assert.True(hasUnreadBefore);
        Assert.Equal(1, afterFirst);
        Assert.Equal(0, afterAll);
        Assert.Equal(0, afterLowering);
        Assert.False(hasUnreadAfter);
        Assert.Equal((timeProvider.UtcNow.UtcDateTime, (DateTime?)null), await ReadMarkersAsync(memberId));
    }

    [Fact]
    public async Task The_admin_side_counts_user_replies_newer_than_the_shared_marker_and_skips_the_callers_own_thread()
    {
        Guid adminId = await CreateUserAsync("admin@example.com", "Admin");
        Guid otherAdminId = await CreateUserAsync("other.admin@example.com", "OtherAdmin");
        Guid bobId = await CreateUserAsync("bob@example.com", "Bob");
        Guid carolId = await CreateUserAsync("carol@example.com", "Carol");
        await PostAsync(bobId, adminId, "To Bob", false);
        await PostAsync(carolId, adminId, "To Carol", false);
        await PostAsync(adminId, otherAdminId, "To the admin", false);
        Advance();
        AdminMessage? bobReply = await ReplyAsync(bobId, "From Bob");
        await ReplyAsync(carolId, "From Carol");
        await ReplyAsync(adminId, "From the admin");
        Advance();
        await ReplyAsync(bobId, "From Bob again");

        int adminBefore = await CountUnreadForAdminsAsync(adminId);
        int otherAdminBefore = await CountUnreadForAdminsAsync(otherAdminId);
        await MarkAdminReadAsync(bobId, bobReply!.CreatedAt);
        int adminAfterBob = await CountUnreadForAdminsAsync(adminId);
        int otherAdminAfterBob = await CountUnreadForAdminsAsync(otherAdminId);

        Assert.Equal(3, adminBefore);
        Assert.Equal(4, otherAdminBefore);
        Assert.Equal(2, adminAfterBob);
        Assert.Equal(3, otherAdminAfterBob);
        Assert.Equal(((DateTime?)null, bobReply.CreatedAt), await ReadMarkersAsync(bobId));
    }

    [Fact]
    public async Task The_pending_warning_is_the_oldest_unacknowledged_admin_warning_and_acknowledging_keeps_the_first_time()
    {
        Guid adminId = await CreateUserAsync("admin@example.com", "Admin");
        Guid memberId = await CreateUserAsync("member@example.com", "Bob");
        Guid carolId = await CreateUserAsync("carol@example.com", "Carol");
        await PostAsync(memberId, adminId, "Plain", false);
        Advance();
        AdminMessage? first = await PostAsync(memberId, adminId, "First warning", true);
        Advance();
        AdminMessage? second = await PostAsync(memberId, adminId, "Second warning", true);
        AdminMessage? carolWarning = await PostAsync(carolId, adminId, "Carol warning", true);
        Advance();

        PendingWarning? pendingFirst = await GetPendingWarningAsync(memberId);
        int unacknowledgedBefore = (await GetThreadAsync(memberId))!.UnacknowledgedWarningCount;
        DateTime acknowledgedAt = timeProvider.UtcNow.UtcDateTime;
        AdminMessage? acknowledged = await AcknowledgeAsync(memberId, first!.Id);
        Advance();
        AdminMessage? again = await AcknowledgeAsync(memberId, first.Id);
        AdminMessage? foreign = await AcknowledgeAsync(memberId, carolWarning!.Id);
        PendingWarning? pendingSecond = await GetPendingWarningAsync(memberId);
        await AcknowledgeAsync(memberId, second!.Id);
        PendingWarning? pendingNone = await GetPendingWarningAsync(memberId);

        Assert.Equal(new PendingWarning(first.Id, "First warning", first.CreatedAt), pendingFirst);
        Assert.Equal(2, unacknowledgedBefore);
        Assert.Equal(acknowledgedAt, acknowledged!.AcknowledgedAt);
        Assert.Equal(acknowledgedAt, again!.AcknowledgedAt);
        Assert.Null(foreign);
        Assert.Equal(second.Id, pendingSecond?.Id);
        Assert.Null(pendingNone);
        Assert.Equal(carolWarning.Id, (await GetPendingWarningAsync(carolId))?.Id);
    }

    [Fact]
    public async Task A_message_lookup_is_scoped_to_the_callers_thread()
    {
        Guid adminId = await CreateUserAsync("admin@example.com", "Admin");
        Guid memberId = await CreateUserAsync("member@example.com", "Bob");
        Guid carolId = await CreateUserAsync("carol@example.com", "Carol");
        AdminMessage? message = await PostAsync(memberId, adminId, "Hello", true);

        await using PigeonWatchDbContext db = CreateContext();
        IAdminThreadRepository repository = CreateRepository(db);

        Assert.Equal(message, await repository.GetMessageForUserAsync(memberId, message!.Id, cancellationToken));
        Assert.Null(await repository.GetMessageForUserAsync(carolId, message.Id, cancellationToken));
    }

    [Fact]
    public async Task Messages_page_newest_first_and_a_page_past_the_end_is_empty_with_the_real_total()
    {
        Guid adminId = await CreateUserAsync("admin@example.com", "Admin");
        Guid memberId = await CreateUserAsync("member@example.com", "Bob");

        for (int index = 0; index < 3; index++)
        {
            await PostAsync(memberId, adminId, $"Message {index}", false);
            Advance();
        }

        await using PigeonWatchDbContext db = CreateContext();
        IAdminThreadRepository repository = CreateRepository(db);
        AdminMessagePage? first = await repository.ListMessagesAsync(memberId, 1, 2, cancellationToken);
        AdminMessagePage? past = await repository.ListMessagesAsync(memberId, 3, 2, cancellationToken);

        Assert.Equal(["Message 2", "Message 1"], first!.Items.Select(item => item.Text));
        Assert.Equal(3, first.TotalCount);
        Assert.Empty(past!.Items);
        Assert.Equal(3, past.TotalCount);
    }

    [Fact]
    public async Task The_admin_list_orders_by_last_message_flags_member_replies_and_leaves_out_the_callers_own_thread()
    {
        Guid adminId = await CreateUserAsync("admin@example.com", "Admin");
        Guid otherAdminId = await CreateUserAsync("other.admin@example.com", "OtherAdmin");
        Guid bobId = await CreateUserAsync("bob@example.com", "Bob");
        Guid carolId = await CreateUserAsync("carol@example.com", "Carol");
        await PostAsync(bobId, adminId, "Hello Bob", false);
        Advance();
        await PostAsync(carolId, adminId, "Hello Carol", false);
        Advance();
        await PostAsync(adminId, otherAdminId, "Hello Admin", false);
        Advance();
        await ReplyAsync(bobId, "Hello admin");
        DateTime bobRepliedAt = timeProvider.UtcNow.UtcDateTime;
        Advance();

        AdminThreadPage before = await ListForAdminsAsync(adminId, 1);
        await MarkAdminReadAsync(bobId, timeProvider.UtcNow.UtcDateTime);
        AdminThreadPage after = await ListForAdminsAsync(adminId, 1);
        AdminThreadPage pastTheEnd = await ListForAdminsAsync(adminId, 2);
        AdminThreadPage asOtherAdmin = await ListForAdminsAsync(otherAdminId, 1);

        Assert.Equal(2, before.TotalCount);
        Assert.Equal([bobId, carolId], before.Items.Select(item => item.UserId));
        Assert.Equal(["Bob", "Carol"], before.Items.Select(item => item.DisplayName));
        Assert.Equal([true, false], before.Items.Select(item => item.HasUnread));
        Assert.Equal(bobRepliedAt, before.Items[0].LastMessageAt);
        Assert.Equal(DateTimeKind.Utc, before.Items[0].LastMessageAt.Kind);
        Assert.Equal([false, false], after.Items.Select(item => item.HasUnread));
        Assert.Empty(pastTheEnd.Items);
        Assert.Equal(2, pastTheEnd.TotalCount);
        Assert.Equal(3, asOtherAdmin.TotalCount);
        Assert.Contains(asOtherAdmin.Items, item => item.UserId == adminId);
    }

    public void Dispose()
    {
        connection.Dispose();
    }

    private async Task<AdminThreadPage> ListForAdminsAsync(Guid excludedUserId, int page)
    {
        await using PigeonWatchDbContext db = CreateContext();

        return await CreateRepository(db).ListForAdminsAsync(excludedUserId, page, AdminMessageRules.PageSize, cancellationToken);
    }

    private void Advance()
    {
        timeProvider.UtcNow = timeProvider.UtcNow.AddSeconds(1);
    }

    private async Task<AdminMessage?> PostAsync(Guid userId, Guid adminId, string text, bool isWarning)
    {
        await using PigeonWatchDbContext db = CreateContext();

        return await CreateRepository(db).PostAsAdminAsync(userId, adminId, text, isWarning, timeProvider.UtcNow.UtcDateTime, cancellationToken);
    }

    private async Task<AdminMessage?> ReplyAsync(Guid userId, string text)
    {
        await using PigeonWatchDbContext db = CreateContext();

        return await CreateRepository(db).ReplyAsUserAsync(userId, text, timeProvider.UtcNow.UtcDateTime, cancellationToken);
    }

    private async Task<AdminMessagePage?> ListAsync(Guid userId, int page)
    {
        await using PigeonWatchDbContext db = CreateContext();

        return await CreateRepository(db).ListMessagesAsync(userId, page, AdminMessageRules.PageSize, cancellationToken);
    }

    private async Task<AdminThread?> GetThreadAsync(Guid userId)
    {
        await using PigeonWatchDbContext db = CreateContext();

        return await CreateRepository(db).GetThreadForUserAsync(userId, cancellationToken);
    }

    private async Task<bool> MarkUserReadAsync(Guid userId, DateTime seenAt)
    {
        await using PigeonWatchDbContext db = CreateContext();

        return await CreateRepository(db).MarkUserReadAsync(userId, seenAt, timeProvider.UtcNow.UtcDateTime, cancellationToken);
    }

    private async Task<bool> MarkAdminReadAsync(Guid userId, DateTime seenAt)
    {
        await using PigeonWatchDbContext db = CreateContext();

        return await CreateRepository(db).MarkAdminReadAsync(userId, seenAt, timeProvider.UtcNow.UtcDateTime, cancellationToken);
    }

    private async Task<AdminMessage?> AcknowledgeAsync(Guid userId, Guid messageId)
    {
        await using PigeonWatchDbContext db = CreateContext();

        return await CreateRepository(db).AcknowledgeAsync(userId, messageId, timeProvider.UtcNow.UtcDateTime, cancellationToken);
    }

    private async Task<PendingWarning?> GetPendingWarningAsync(Guid userId)
    {
        await using PigeonWatchDbContext db = CreateContext();

        return await CreateRepository(db).GetPendingWarningAsync(userId, cancellationToken);
    }

    private async Task<int> CountUnreadForUserAsync(Guid userId)
    {
        await using PigeonWatchDbContext db = CreateContext();

        return await CreateRepository(db).CountUnreadForUserAsync(userId, cancellationToken);
    }

    private async Task<int> CountUnreadForAdminsAsync(Guid excludedUserId)
    {
        await using PigeonWatchDbContext db = CreateContext();

        return await CreateRepository(db).CountUnreadForAdminsAsync(excludedUserId, cancellationToken);
    }

    private async Task<int> CountThreadsAsync()
    {
        await using PigeonWatchDbContext db = CreateContext();

        return await db.AdminThreads.CountAsync(cancellationToken);
    }

    private async Task<(DateTime? UserLastReadAt, DateTime? AdminLastReadAt)> ReadMarkersAsync(Guid userId)
    {
        await using PigeonWatchDbContext db = CreateContext();
        AdminThreadEntity entity = await db.AdminThreads.AsNoTracking().SingleAsync(e => e.UserId == userId, cancellationToken);

        return (entity.UserLastReadAt, entity.AdminLastReadAt);
    }

    private async Task<Guid> CreateUserAsync(string email, string displayName)
    {
        ApplicationUser user = new()
        {
            Email = email,
            NormalizedEmail = normalizer.NormalizeEmail(email)!,
            UserName = email,
            NormalizedUserName = normalizer.NormalizeName(email)!,
            DisplayName = displayName,
            PasswordHash = "hash",
            SecurityStamp = Guid.NewGuid().ToString()
        };

        await using PigeonWatchDbContext db = CreateContext();
        PigeonWatchUserStore store = new(db, new UserAccountMapper(), normalizer, new IdentityErrorDescriber(), NullLogger<PigeonWatchUserStore>.Instance);
        IdentityResult result = await store.CreateAsync(user, cancellationToken);

        Assert.True(result.Succeeded);

        return user.Id;
    }

    private IAdminThreadRepository CreateRepository(PigeonWatchDbContext db)
    {
        return new AdminThreadRepository(db, new AdminThreadMapper());
    }

    private PigeonWatchDbContext CreateContext()
    {
        DbContextOptions<PigeonWatchDbContext> options = new DbContextOptionsBuilder<PigeonWatchDbContext>()
            .UseSqlite(connection)
            .AddInterceptors(new AuditSaveChangesInterceptor(
                new HttpContextCurrentUserProvider(new HttpContextAccessor(), NullLogger<HttpContextCurrentUserProvider>.Instance),
                timeProvider))
            .Options;

        return new PigeonWatchDbContext(options);
    }
}
