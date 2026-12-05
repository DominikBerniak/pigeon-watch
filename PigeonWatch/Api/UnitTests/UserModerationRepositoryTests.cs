using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Identity;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.Extensions.Logging.Abstractions;
using PigeonWatch.BusinessObjects;
using PigeonWatch.Data;
using PigeonWatch.Data.Auditing;
using PigeonWatch.Data.Entities;
using PigeonWatch.Data.Identity;
using PigeonWatch.Data.Mappers;
using PigeonWatch.Data.Repositories;

namespace PigeonWatch.UnitTests;

public sealed class UserModerationRepositoryTests : IDisposable
{
    private readonly SqliteConnection connection = new("DataSource=:memory:");
    private readonly UpperInvariantLookupNormalizer normalizer = new();
    private readonly ManualTimeProvider timeProvider = new(new DateTimeOffset(2026, 12, 2, 12, 0, 0, TimeSpan.Zero));
    private readonly CancellationToken cancellationToken = TestContext.Current.CancellationToken;

    public UserModerationRepositoryTests()
    {
        connection.Open();
        using PigeonWatchDbContext db = CreateContext();
        db.Database.EnsureCreated();
    }

    [Fact]
    public async Task Search_matches_part_of_the_normalized_display_name_and_orders_by_name()
    {
        Guid bobId = await CreateUserAsync("bob@example.com", "Bobby");
        Guid abbotId = await CreateUserAsync("abbot@example.com", "abbot");
        await CreateUserAsync("carol@example.com", "Carol");

        AdminUserPage page = await SearchAsync("bO", 1);
        AdminUserPage byEmail = await SearchAsync("bob@example.com", 1);

        Assert.Equal(2, page.TotalCount);
        Assert.Equal([abbotId, bobId], page.Items.Select(item => item.Id));
        Assert.Equal(["abbot", "Bobby"], page.Items.Select(item => item.DisplayName));
        Assert.Equal(0, byEmail.TotalCount);
        Assert.Empty(byEmail.Items);
    }

    [Theory]
    [InlineData(ModerationRules.UserPageSizeSmall)]
    [InlineData(ModerationRules.UserPageSizeMedium)]
    [InlineData(ModerationRules.UserPageSizeLarge)]
    public async Task Search_without_a_query_pages_every_user_by_the_page_size(int pageSize)
    {
        for (int index = 0; index < pageSize + 1; index++)
            await CreateUserAsync($"user{index:00}@example.com", $"User{index:00}");

        AdminUserPage first = await SearchAsync(null, 1, pageSize);
        AdminUserPage second = await SearchAsync(null, 2, pageSize);
        AdminUserPage past = await SearchAsync(null, 3, pageSize);

        Assert.Equal(pageSize, first.Items.Count);
        Assert.Equal("User00", first.Items[0].DisplayName);
        Assert.Equal($"User{pageSize:00}", Assert.Single(second.Items).DisplayName);
        Assert.Empty(past.Items);
        Assert.Equal(pageSize + 1, past.TotalCount);
    }

    [Fact]
    public async Task Search_items_carry_the_admin_role_the_active_ban_and_the_warning_count()
    {
        Guid adminId = await CreateUserAsync("admin@example.com", "Admin");
        Guid bannedId = await CreateUserAsync("banned@example.com", "Banned");
        Guid expiredId = await CreateUserAsync("expired@example.com", "Expired");
        Guid liftedId = await CreateUserAsync("lifted@example.com", "Lifted");
        await GrantAdminAsync(adminId);
        DateTime now = timeProvider.UtcNow.UtcDateTime;
        await BanAsync(bannedId, now.AddDays(7), adminId);
        await BanAsync(expiredId, now.AddMinutes(1), adminId);
        await BanAsync(liftedId, null, adminId);
        await LiftAsync(liftedId, adminId);
        await PostAsync(bannedId, adminId, "Note", false);
        await PostAsync(bannedId, adminId, "First warning", true);
        await PostAsync(bannedId, adminId, "Second warning", true);
        await ReplyAsync(bannedId, "Sorry");
        timeProvider.UtcNow = timeProvider.UtcNow.AddMinutes(2);

        AdminUserPage page = await SearchAsync(null, 1);
        AdminUserSummary admin = page.Items.Single(item => item.Id == adminId);
        AdminUserSummary banned = page.Items.Single(item => item.Id == bannedId);
        AdminUserSummary expired = page.Items.Single(item => item.Id == expiredId);
        AdminUserSummary lifted = page.Items.Single(item => item.Id == liftedId);

        Assert.True(admin.IsAdmin);
        Assert.False(banned.IsAdmin);
        Assert.True(banned.IsBanned);
        Assert.Equal(now.AddDays(7), banned.BanEndsAt);
        Assert.Equal(DateTimeKind.Utc, banned.BanEndsAt!.Value.Kind);
        Assert.Equal(2, banned.WarningCount);
        Assert.False(expired.IsBanned);
        Assert.Null(expired.BanEndsAt);
        Assert.False(lifted.IsBanned);
        Assert.Equal(0, admin.WarningCount);
    }

    [Fact]
    public async Task Detail_carries_the_ban_history_newest_first_the_active_ban_and_both_warning_counts()
    {
        Guid adminId = await CreateUserAsync("admin@example.com", "Admin");
        DateTime joinedAt = timeProvider.UtcNow.UtcDateTime;
        Guid memberId = await CreateUserAsync("member@example.com", "Member");
        await BanAsync(memberId, null, adminId);
        Advance();
        await LiftAsync(memberId, adminId);
        Advance();
        DateTime endsAt = timeProvider.UtcNow.UtcDateTime.AddDays(3);
        await BanAsync(memberId, endsAt, adminId);
        AdminMessage? warning = await PostAsync(memberId, adminId, "First warning", true);
        await PostAsync(memberId, adminId, "Second warning", true);
        await PostAsync(memberId, adminId, "Note", false);
        await AcknowledgeAsync(memberId, warning!.Id);

        AdminUserDetail? detail = await GetUserAsync(memberId);

        Assert.NotNull(detail);
        Assert.Equal(memberId, detail.Id);
        Assert.Equal("Member", detail.DisplayName);
        Assert.Equal(joinedAt, detail.CreatedAt);
        Assert.Equal(DateTimeKind.Utc, detail.CreatedAt.Kind);
        Assert.False(detail.IsAdmin);
        Assert.NotNull(detail.ActiveBan);
        Assert.Equal(endsAt, detail.ActiveBan.EndsAt);
        Assert.Equal(2, detail.Bans.Count);
        Assert.Equal(detail.ActiveBan.Id, detail.Bans[0].Id);
        Assert.Null(detail.Bans[0].LiftedAt);
        Assert.Null(detail.Bans[1].EndsAt);
        Assert.NotNull(detail.Bans[1].LiftedAt);
        Assert.Equal(2, detail.WarningCount);
        Assert.Equal(1, detail.UnacknowledgedWarningCount);
    }

    [Fact]
    public async Task Detail_of_an_unknown_user_is_null()
    {
        Assert.Null(await GetUserAsync(Guid.NewGuid()));
    }

    [Fact]
    public async Task Ban_rotates_the_security_stamp_and_the_concurrency_stamp_with_the_ban_row()
    {
        Guid adminId = await CreateUserAsync("admin@example.com", "Admin");
        Guid memberId = await CreateUserAsync("member@example.com", "Member");
        UserAccountEntity before = await ReadUserAccountAsync(memberId);

        await BanAsync(memberId, null, adminId);

        UserAccountEntity after = await ReadUserAccountAsync(memberId);
        AdminUserDetail? detail = await GetUserAsync(memberId);

        Assert.False(string.IsNullOrWhiteSpace(after.SecurityStamp));
        Assert.NotEqual(before.SecurityStamp, after.SecurityStamp);
        Assert.NotEqual(before.ConcurrencyStamp, after.ConcurrencyStamp);
        Assert.NotNull(detail?.ActiveBan);
    }

    [Fact]
    public async Task Ban_writes_nothing_when_the_user_changed_after_it_was_read()
    {
        Guid adminId = await CreateUserAsync("admin@example.com", "Admin");
        Guid memberId = await CreateUserAsync("member@example.com", "Member");
        ConcurrentUserChangeInterceptor concurrentChange = new(memberId);

        await using (PigeonWatchDbContext db = CreateContext(concurrentChange))
        {
            await Assert.ThrowsAsync<DbUpdateConcurrencyException>(() =>
                new UserBanRepository(db, new UserBanMapper()).BanAsync(memberId, null, "Spam", adminId, timeProvider.UtcNow.UtcDateTime, cancellationToken));
        }

        await using PigeonWatchDbContext readDb = CreateContext();
        int banRows = await readDb.UserBans.CountAsync(e => e.UserId == memberId, cancellationToken);

        Assert.Equal(1, concurrentChange.ChangedRows);
        Assert.Equal(0, banRows);
    }

    [Fact]
    public async Task A_concurrent_second_ban_of_the_same_user_writes_nothing_and_leaves_one_active_ban()
    {
        Guid adminId = await CreateUserAsync("admin@example.com", "Admin");
        Guid otherAdminId = await CreateUserAsync("other.admin@example.com", "OtherAdmin");
        Guid memberId = await CreateUserAsync("member@example.com", "Member");
        ConcurrentBanInterceptor concurrentBan = new(() => BanAsync(memberId, null, otherAdminId));

        await using (PigeonWatchDbContext db = CreateContext(concurrentBan))
        {
            await Assert.ThrowsAsync<DbUpdateConcurrencyException>(() =>
                new UserBanRepository(db, new UserBanMapper()).BanAsync(memberId, timeProvider.UtcNow.UtcDateTime.AddDays(1), "Spam", adminId, timeProvider.UtcNow.UtcDateTime, cancellationToken));
        }

        await using PigeonWatchDbContext readDb = CreateContext();
        List<UserBanEntity> bans = await readDb.UserBans.AsNoTracking().Where(e => e.UserId == memberId).ToListAsync(cancellationToken);

        Assert.Equal(1, concurrentBan.Runs);
        UserBanEntity ban = Assert.Single(bans);
        Assert.Equal(otherAdminId, ban.BannedBy);
        Assert.Null(ban.EndsAt);
        Assert.Null(ban.LiftedAt);
    }

    public void Dispose()
    {
        connection.Dispose();
    }

    private void Advance()
    {
        timeProvider.UtcNow = timeProvider.UtcNow.AddSeconds(1);
    }

    private async Task<AdminUserPage> SearchAsync(string? query, int page, int pageSize = ModerationRules.UserDefaultPageSize)
    {
        await using PigeonWatchDbContext db = CreateContext();

        return await CreateRepository(db).SearchUsersAsync(query, page, pageSize, timeProvider.UtcNow.UtcDateTime, cancellationToken);
    }

    private async Task<AdminUserDetail?> GetUserAsync(Guid userId)
    {
        await using PigeonWatchDbContext db = CreateContext();

        return await CreateRepository(db).GetUserAsync(userId, timeProvider.UtcNow.UtcDateTime, cancellationToken);
    }

    private async Task BanAsync(Guid userId, DateTime? endsAt, Guid adminId)
    {
        await using PigeonWatchDbContext db = CreateContext();
        await new UserBanRepository(db, new UserBanMapper()).BanAsync(userId, endsAt, "Spam", adminId, timeProvider.UtcNow.UtcDateTime, cancellationToken);
    }

    private async Task LiftAsync(Guid userId, Guid adminId)
    {
        await using PigeonWatchDbContext db = CreateContext();
        await new UserBanRepository(db, new UserBanMapper()).LiftActiveBanAsync(userId, adminId, timeProvider.UtcNow.UtcDateTime, cancellationToken);
    }

    private async Task<AdminMessage?> PostAsync(Guid userId, Guid adminId, string text, bool isWarning)
    {
        await using PigeonWatchDbContext db = CreateContext();
        AdminMessage? message = await new AdminThreadRepository(db, new AdminThreadMapper()).PostAsAdminAsync(userId, adminId, text, isWarning, timeProvider.UtcNow.UtcDateTime, cancellationToken);
        Advance();

        return message;
    }

    private async Task ReplyAsync(Guid userId, string text)
    {
        await using PigeonWatchDbContext db = CreateContext();
        await new AdminThreadRepository(db, new AdminThreadMapper()).ReplyAsUserAsync(userId, text, timeProvider.UtcNow.UtcDateTime, cancellationToken);
        Advance();
    }

    private async Task AcknowledgeAsync(Guid userId, Guid messageId)
    {
        await using PigeonWatchDbContext db = CreateContext();
        await new AdminThreadRepository(db, new AdminThreadMapper()).AcknowledgeAsync(userId, messageId, timeProvider.UtcNow.UtcDateTime, cancellationToken);
    }

    private async Task GrantAdminAsync(Guid userId)
    {
        await using PigeonWatchDbContext db = CreateContext();
        RoleEntity role = new()
        {
            Name = RoleNames.Admin,
            NormalizedName = normalizer.NormalizeName(RoleNames.Admin),
            ConcurrencyStamp = Guid.NewGuid().ToString()
        };
        db.Roles.Add(role);
        db.UserRoles.Add(new UserRoleEntity { UserId = userId, Role = role });
        await db.SaveChangesAsync(cancellationToken);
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

    private IUserModerationRepository CreateRepository(PigeonWatchDbContext db)
    {
        return new UserModerationRepository(db, normalizer, new UserBanMapper(), new AdminUserMapper());
    }

    private async Task<UserAccountEntity> ReadUserAccountAsync(Guid userId)
    {
        await using PigeonWatchDbContext db = CreateContext();

        return await db.UserAccounts.AsNoTracking().SingleAsync(e => e.Id == userId, cancellationToken);
    }

    private PigeonWatchDbContext CreateContext(params IInterceptor[] extraInterceptors)
    {
        DbContextOptions<PigeonWatchDbContext> options = new DbContextOptionsBuilder<PigeonWatchDbContext>()
            .UseSqlite(connection)
            .AddInterceptors(new AuditSaveChangesInterceptor(
                new HttpContextCurrentUserProvider(new HttpContextAccessor(), NullLogger<HttpContextCurrentUserProvider>.Instance),
                timeProvider))
            .AddInterceptors(extraInterceptors)
            .Options;

        return new PigeonWatchDbContext(options);
    }

    private sealed class ConcurrentUserChangeInterceptor(Guid userId) : SaveChangesInterceptor
    {
        public int ChangedRows { get; private set; }

        public override async ValueTask<InterceptionResult<int>> SavingChangesAsync(
            DbContextEventData eventData,
            InterceptionResult<int> result,
            CancellationToken cancellationToken = default)
        {
            string newStamp = Guid.NewGuid().ToString();
            string id = userId.ToString().ToUpperInvariant();
            ChangedRows += await eventData.Context!.Database.ExecuteSqlAsync(
                $"UPDATE USER_ACCOUNT SET CONCURRENCY_STAMP = {newStamp} WHERE upper(ID) = {id}",
                cancellationToken);

            return result;
        }
    }

    private sealed class ConcurrentBanInterceptor(Func<Task> concurrentBan) : SaveChangesInterceptor
    {
        public int Runs { get; private set; }

        public override async ValueTask<InterceptionResult<int>> SavingChangesAsync(
            DbContextEventData eventData,
            InterceptionResult<int> result,
            CancellationToken cancellationToken = default)
        {
            if (Runs == 0)
            {
                Runs++;
                await concurrentBan();
            }

            return result;
        }
    }
}
