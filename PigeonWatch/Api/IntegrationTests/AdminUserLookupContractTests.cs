using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Logging.Testing;

namespace PigeonWatch.IntegrationTests;

public sealed class AdminUserLookupContractTests : IDisposable
{
    private const string aliceEmail = "alice.lookup@example.com";
    private const string aliceDisplayName = "AliceLookup";
    private const string bobEmail = "bob.lookup@example.net";
    private const string bobDisplayName = "BobLookup";
    private const string carolEmail = "carol.lookup@example.org";
    private const string carolDisplayName = "CarolLookup";
    private const string daveEmail = "dave.lookup@example.com";
    private const string daveDisplayName = "AbbotLookup";
    private const string password = "Passw0rd!lookup1";
    private const double latitude = 52.2297;
    private const double longitude = 21.0122;

    private readonly ManualTimeProvider clock = new(DateTimeOffset.FromUnixTimeSeconds(DateTimeOffset.UtcNow.ToUnixTimeSeconds()));
    private readonly PigeonWatchApiFactory factory;
    private readonly List<TestUser> users = [];
    private readonly CancellationToken cancellationToken = TestContext.Current.CancellationToken;

    public AdminUserLookupContractTests()
    {
        factory = new PigeonWatchApiFactory(clock, adminEmails: [aliceEmail]);
    }

    [Fact]
    public async Task A_member_gets_403_on_the_search_the_detail_and_the_conversation_list()
    {
        World world = await SeedAsync();

        using HttpResponseMessage search = await world.Carol.Client.GetAsync("/admin/users?query=bo&page=1", cancellationToken);
        using HttpResponseMessage detail = await world.Carol.Client.GetAsync($"/admin/users/{world.Bob.Id}", cancellationToken);
        using HttpResponseMessage threads = await world.Carol.Client.GetAsync("/admin/threads?page=1", cancellationToken);

        Assert.Equal(HttpStatusCode.Forbidden, search.StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, detail.StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, threads.StatusCode);
    }

    [Fact]
    public async Task Search_finds_users_by_display_name_case_insensitively_ordered_by_name_with_the_total()
    {
        World world = await SeedAsync();

        using HttpResponseMessage response = await world.Alice.Client.GetAsync("/admin/users?query=bo&page=1", cancellationToken);
        UserPageView page = await ReadUserPageAsync(response);
        using HttpResponseMessage upperCase = await world.Alice.Client.GetAsync("/admin/users?query=%20BOB%20", cancellationToken);
        UserPageView upperCasePage = await ReadUserPageAsync(upperCase);
        using HttpResponseMessage byEmail = await world.Alice.Client.GetAsync($"/admin/users?query={Uri.EscapeDataString(bobEmail)}", cancellationToken);
        UserPageView byEmailPage = await ReadUserPageAsync(byEmail);

        Assert.Equal("no-store, private", NormalizedCacheControl(response));
        Assert.Equal(2, page.TotalCount);
        Assert.Equal([daveDisplayName, bobDisplayName], page.Items.Select(item => item.DisplayName));
        Assert.Equal([world.Dave.Id, world.Bob.Id], page.Items.Select(item => item.Id));
        UserItemView bob = page.Items[1];
        Assert.False(bob.IsAdmin);
        Assert.False(bob.IsBanned);
        Assert.Null(bob.BanEndsAt);
        Assert.Equal(0, bob.WarningCount);
        Assert.Equal(1, upperCasePage.TotalCount);
        Assert.Equal(world.Bob.Id, Assert.Single(upperCasePage.Items).Id);
        Assert.Equal(0, byEmailPage.TotalCount);
        Assert.Empty(byEmailPage.Items);
    }

    [Fact]
    public async Task An_empty_query_lists_every_user_and_a_page_past_the_end_is_empty_with_the_total()
    {
        World world = await SeedAsync();

        using HttpResponseMessage noQuery = await world.Alice.Client.GetAsync("/admin/users", cancellationToken);
        UserPageView noQueryPage = await ReadUserPageAsync(noQuery);
        using HttpResponseMessage blankQuery = await world.Alice.Client.GetAsync("/admin/users?query=%20%20&page=1", cancellationToken);
        UserPageView blankQueryPage = await ReadUserPageAsync(blankQuery);
        using HttpResponseMessage pastTheEnd = await world.Alice.Client.GetAsync("/admin/users?page=2", cancellationToken);
        UserPageView pastTheEndPage = await ReadUserPageAsync(pastTheEnd);

        Assert.Equal(4, noQueryPage.TotalCount);
        Assert.Equal([daveDisplayName, aliceDisplayName, bobDisplayName, carolDisplayName], noQueryPage.Items.Select(item => item.DisplayName));
        Assert.Equal([false, true, false, false], noQueryPage.Items.Select(item => item.IsAdmin));
        Assert.Equal(noQueryPage.Items.Select(item => item.Id), blankQueryPage.Items.Select(item => item.Id));
        Assert.Equal(4, blankQueryPage.TotalCount);
        Assert.Empty(pastTheEndPage.Items);
        Assert.Equal(4, pastTheEndPage.TotalCount);
    }

    [Theory]
    [InlineData("0")]
    [InlineData("-1")]
    [InlineData("2147483647")]
    public async Task An_invalid_search_page_is_400_invalid_page(string page)
    {
        World world = await SeedAsync();

        using HttpResponseMessage response = await world.Alice.Client.GetAsync($"/admin/users?query=bo&page={page}", cancellationToken);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal(["InvalidPage"], await ReadErrorCodesAsync(response));
    }

    [Fact]
    public async Task Without_a_page_size_the_search_pages_by_ten()
    {
        World world = await SeedAsync();

        using HttpResponseMessage first = await world.Alice.Client.GetAsync("/admin/users?page=1", cancellationToken);
        UserPageView firstPage = await ReadUserPageAsync(first);
        using HttpResponseMessage lastPage = await world.Alice.Client.GetAsync($"/admin/users?page={int.MaxValue / 10}", cancellationToken);
        UserPageView lastPageView = await ReadUserPageAsync(lastPage);
        using HttpResponseMessage pastLastPage = await world.Alice.Client.GetAsync($"/admin/users?page={int.MaxValue / 10 + 1}", cancellationToken);

        Assert.Equal(4, firstPage.TotalCount);
        Assert.Equal(4, firstPage.Items.Count);
        Assert.Empty(lastPageView.Items);
        Assert.Equal(4, lastPageView.TotalCount);
        Assert.Equal(HttpStatusCode.BadRequest, pastLastPage.StatusCode);
        Assert.Equal(["InvalidPage"], await ReadErrorCodesAsync(pastLastPage));
    }

    [Theory]
    [InlineData(10)]
    [InlineData(20)]
    [InlineData(30)]
    public async Task Each_supported_page_size_is_accepted_and_bounds_the_page(int pageSize)
    {
        World world = await SeedAsync();
        int lastPage = int.MaxValue / pageSize;

        using HttpResponseMessage first = await world.Alice.Client.GetAsync($"/admin/users?page=1&pageSize={pageSize}", cancellationToken);
        UserPageView firstPage = await ReadUserPageAsync(first);
        using HttpResponseMessage last = await world.Alice.Client.GetAsync($"/admin/users?page={lastPage}&pageSize={pageSize}", cancellationToken);
        UserPageView lastPageView = await ReadUserPageAsync(last);
        using HttpResponseMessage pastLast = await world.Alice.Client.GetAsync($"/admin/users?page={lastPage + 1}&pageSize={pageSize}", cancellationToken);

        Assert.Equal(4, firstPage.TotalCount);
        Assert.Equal([daveDisplayName, aliceDisplayName, bobDisplayName, carolDisplayName], firstPage.Items.Select(item => item.DisplayName));
        Assert.Empty(lastPageView.Items);
        Assert.Equal(4, lastPageView.TotalCount);
        Assert.Equal(HttpStatusCode.BadRequest, pastLast.StatusCode);
        Assert.Equal(["InvalidPage"], await ReadErrorCodesAsync(pastLast));
    }

    [Theory]
    [InlineData("0")]
    [InlineData("-10")]
    [InlineData("15")]
    [InlineData("31")]
    public async Task An_unsupported_search_page_size_is_400_invalid_page_size(string pageSize)
    {
        World world = await SeedAsync();

        using HttpResponseMessage response = await world.Alice.Client.GetAsync($"/admin/users?query=bo&page=1&pageSize={pageSize}", cancellationToken);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal(["InvalidPageSize"], await ReadErrorCodesAsync(response));
    }

    [Fact]
    public async Task Search_items_carry_the_active_ban_and_the_warning_count()
    {
        World world = await SeedAsync();
        DateTimeOffset endsAt = clock.GetUtcNow().AddDays(7);
        await PostAdminMessageAsync(world.Alice, world.Bob.Id, "A note", false);
        await PostAdminMessageAsync(world.Alice, world.Bob.Id, "First warning", true);
        await PostAdminMessageAsync(world.Alice, world.Bob.Id, "Second warning", true);
        await BanAsync(world.Alice, world.Bob.Id, endsAt, "Spam");
        await BanAsync(world.Alice, world.Carol.Id, null, "Abuse");

        using HttpResponseMessage response = await world.Alice.Client.GetAsync("/admin/users", cancellationToken);
        UserPageView page = await ReadUserPageAsync(response);
        UserItemView bob = page.Items.Single(item => item.Id == world.Bob.Id);
        UserItemView carol = page.Items.Single(item => item.Id == world.Carol.Id);
        UserItemView dave = page.Items.Single(item => item.Id == world.Dave.Id);

        Assert.True(bob.IsBanned);
        Assert.Equal(endsAt.UtcDateTime, bob.BanEndsAt?.UtcDateTime);
        Assert.Equal(2, bob.WarningCount);
        Assert.True(carol.IsBanned);
        Assert.Null(carol.BanEndsAt);
        Assert.Equal(0, carol.WarningCount);
        Assert.False(dave.IsBanned);
        Assert.Null(dave.BanEndsAt);
    }

    [Fact]
    public async Task Detail_returns_the_profile_the_active_ban_the_ban_history_newest_first_and_the_warning_counts()
    {
        DateTime joinedAt = clock.GetUtcNow().UtcDateTime;
        World world = await SeedAsync();
        await PostAdminMessageAsync(world.Alice, world.Bob.Id, "A note", false);
        Guid firstWarningId = await PostAdminMessageAsync(world.Alice, world.Bob.Id, "First warning", true);
        await PostAdminMessageAsync(world.Alice, world.Bob.Id, "Second warning", true);
        await AcknowledgeAsync(world.Bob, firstWarningId);
        clock.Advance(TimeSpan.FromMinutes(1));
        DateTime firstBannedAt = clock.GetUtcNow().UtcDateTime;
        await BanAsync(world.Alice, world.Bob.Id, null, "First ban");
        clock.Advance(TimeSpan.FromMinutes(1));
        DateTime liftedAt = clock.GetUtcNow().UtcDateTime;
        await UnbanAsync(world.Alice, world.Bob.Id);
        clock.Advance(TimeSpan.FromMinutes(1));
        DateTime secondBannedAt = clock.GetUtcNow().UtcDateTime;
        DateTimeOffset secondEndsAt = clock.GetUtcNow().AddDays(3);
        await BanAsync(world.Alice, world.Bob.Id, secondEndsAt, "Second ban");

        using HttpResponseMessage response = await world.Alice.Client.GetAsync($"/admin/users/{world.Bob.Id}", cancellationToken);
        string body = await response.Content.ReadAsStringAsync(cancellationToken);
        using JsonDocument document = JsonDocument.Parse(body);
        JsonElement root = document.RootElement;
        JsonElement activeBan = root.GetProperty("activeBan");
        List<JsonElement> bans = root.GetProperty("bans").EnumerateArray().ToList();

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal("no-store, private", NormalizedCacheControl(response));
        Assert.Equal(world.Bob.Id, root.GetProperty("id").GetGuid());
        Assert.Equal(bobDisplayName, root.GetProperty("displayName").GetString());
        Assert.Equal(joinedAt, root.GetProperty("createdAt").GetDateTimeOffset().UtcDateTime);
        Assert.False(root.GetProperty("isAdmin").GetBoolean());
        Assert.True(activeBan.GetProperty("isBanned").GetBoolean());
        Assert.Equal(secondEndsAt.UtcDateTime, activeBan.GetProperty("endsAt").GetDateTimeOffset().UtcDateTime);
        Assert.Equal("Second ban", activeBan.GetProperty("reason").GetString());
        Assert.Equal(secondBannedAt, activeBan.GetProperty("bannedAt").GetDateTimeOffset().UtcDateTime);
        Assert.Equal(2, bans.Count);
        Assert.Equal("Second ban", bans[0].GetProperty("reason").GetString());
        Assert.Equal(secondBannedAt, bans[0].GetProperty("bannedAt").GetDateTimeOffset().UtcDateTime);
        Assert.Equal(secondEndsAt.UtcDateTime, bans[0].GetProperty("endsAt").GetDateTimeOffset().UtcDateTime);
        Assert.Equal(JsonValueKind.Null, bans[0].GetProperty("liftedAt").ValueKind);
        Assert.Equal("First ban", bans[1].GetProperty("reason").GetString());
        Assert.Equal(firstBannedAt, bans[1].GetProperty("bannedAt").GetDateTimeOffset().UtcDateTime);
        Assert.Equal(JsonValueKind.Null, bans[1].GetProperty("endsAt").ValueKind);
        Assert.Equal(liftedAt, bans[1].GetProperty("liftedAt").GetDateTimeOffset().UtcDateTime);
        Assert.Equal(2, root.GetProperty("warningCount").GetInt32());
        Assert.Equal(1, root.GetProperty("unacknowledgedWarningCount").GetInt32());
    }

    [Fact]
    public async Task Detail_of_an_admin_without_bans_has_no_active_ban_and_an_unknown_id_is_404()
    {
        World world = await SeedAsync();

        using HttpResponseMessage admin = await world.Alice.Client.GetAsync($"/admin/users/{world.Alice.Id}", cancellationToken);
        string body = await admin.Content.ReadAsStringAsync(cancellationToken);
        using JsonDocument document = JsonDocument.Parse(body);
        JsonElement root = document.RootElement;
        using HttpResponseMessage unknown = await world.Alice.Client.GetAsync($"/admin/users/{Guid.NewGuid()}", cancellationToken);

        Assert.Equal(HttpStatusCode.OK, admin.StatusCode);
        Assert.True(root.GetProperty("isAdmin").GetBoolean());
        Assert.Equal(JsonValueKind.Null, root.GetProperty("activeBan").ValueKind);
        Assert.Empty(root.GetProperty("bans").EnumerateArray());
        Assert.Equal(0, root.GetProperty("warningCount").GetInt32());
        Assert.Equal(0, root.GetProperty("unacknowledgedWarningCount").GetInt32());
        Assert.Equal(HttpStatusCode.NotFound, unknown.StatusCode);
    }

    [Fact]
    public async Task Admin_threads_list_conversations_by_last_message_newest_first_with_the_admin_side_unread()
    {
        World world = await SeedAsync();
        await PostAdminMessageAsync(world.Alice, world.Bob.Id, "Hello Bob", false);
        clock.Advance(TimeSpan.FromSeconds(1));
        DateTime carolLastMessageAt = clock.GetUtcNow().UtcDateTime;
        await PostAdminMessageAsync(world.Alice, world.Carol.Id, "Hello Carol", false);
        clock.Advance(TimeSpan.FromSeconds(1));
        DateTime bobLastMessageAt = clock.GetUtcNow().UtcDateTime;
        using HttpResponseMessage reply = await world.Bob.Client.PostAsJsonAsync("/admin-thread/messages", new { text = "Hello admin" }, cancellationToken);
        clock.Advance(TimeSpan.FromSeconds(1));

        using HttpResponseMessage before = await world.Alice.Client.GetAsync("/admin/threads?page=1", cancellationToken);
        ThreadPageView beforePage = await ReadThreadPageAsync(before);
        using HttpResponseMessage markRead = await world.Alice.Client.PutAsJsonAsync($"/admin/users/{world.Bob.Id}/read", new { seenAt = clock.GetUtcNow().ToString("O") }, cancellationToken);
        using HttpResponseMessage after = await world.Alice.Client.GetAsync("/admin/threads", cancellationToken);
        ThreadPageView afterPage = await ReadThreadPageAsync(after);
        using HttpResponseMessage pastTheEnd = await world.Alice.Client.GetAsync("/admin/threads?page=2", cancellationToken);
        ThreadPageView pastTheEndPage = await ReadThreadPageAsync(pastTheEnd);
        using HttpResponseMessage pageZero = await world.Alice.Client.GetAsync("/admin/threads?page=0", cancellationToken);

        Assert.Equal(HttpStatusCode.Created, reply.StatusCode);
        Assert.Equal("no-store, private", NormalizedCacheControl(before));
        Assert.Equal(2, beforePage.TotalCount);
        Assert.Equal(
            [
                new ThreadItemView(world.Bob.Id, bobDisplayName, bobLastMessageAt, true),
                new ThreadItemView(world.Carol.Id, carolDisplayName, carolLastMessageAt, false)
            ],
            beforePage.Items);
        Assert.Equal(HttpStatusCode.NoContent, markRead.StatusCode);
        Assert.Equal([false, false], afterPage.Items.Select(item => item.HasUnread));
        Assert.Empty(pastTheEndPage.Items);
        Assert.Equal(2, pastTheEndPage.TotalCount);
        Assert.Equal(HttpStatusCode.BadRequest, pageZero.StatusCode);
        Assert.Equal(["InvalidPage"], await ReadErrorCodesAsync(pageZero));
    }

    [Fact]
    public async Task The_admin_sees_reporter_and_author_ids_and_members_always_get_null()
    {
        World world = await SeedAsync();
        using HttpResponseMessage bobCreate = await PostSightingAsync(world.Bob);
        Guid sightingId = await ReadIdAsync(bobCreate);
        using HttpResponseMessage carolComment = await world.Carol.Client.PostAsJsonAsync($"/sightings/{sightingId}/comments", new { text = "Seen it too" }, cancellationToken);
        clock.Advance(TimeSpan.FromSeconds(1));
        using HttpResponseMessage aliceComment = await world.Alice.Client.PostAsJsonAsync($"/sightings/{sightingId}/comments", new { text = "Thanks for the report" }, cancellationToken);

        Assert.Equal(HttpStatusCode.Created, bobCreate.StatusCode);
        Assert.Equal(HttpStatusCode.Created, carolComment.StatusCode);
        Assert.Equal(HttpStatusCode.Created, aliceComment.StatusCode);
        Assert.Null(await ReadIdPropertyAsync(bobCreate, "reporterId"));
        Assert.Null(await ReadIdPropertyAsync(carolComment, "authorId"));
        Assert.Equal(world.Alice.Id, await ReadIdPropertyAsync(aliceComment, "authorId"));

        foreach (SightingRead read in SightingReads(sightingId))
            Assert.Equal([world.Bob.Id], await ReadReporterIdsAsync(world.Alice, read));

        foreach (TestUser member in new[] { world.Bob, world.Carol })
        {
            foreach (SightingRead read in SightingReads(sightingId))
                Assert.Equal([null], await ReadReporterIdsAsync(member, read));
        }

        Assert.Equal([null], await ReadReporterIdsAsync(world.Bob, new SightingRead(HttpMethod.Get, "/sightings/mine", null, "items")));
        Assert.Equal([world.Alice.Id, world.Carol.Id], await ReadAuthorIdsAsync(world.Alice, sightingId));
        Assert.Equal([null, null], await ReadAuthorIdsAsync(world.Bob, sightingId));
        Assert.Equal([null, null], await ReadAuthorIdsAsync(world.Carol, sightingId));
    }

    [Fact]
    public async Task A_deleted_comments_author_id_is_null_for_everyone()
    {
        World world = await SeedAsync();
        using HttpResponseMessage bobCreate = await PostSightingAsync(world.Bob);
        Guid sightingId = await ReadIdAsync(bobCreate);
        using HttpResponseMessage comment = await world.Carol.Client.PostAsJsonAsync($"/sightings/{sightingId}/comments", new { text = "Seen it too" }, cancellationToken);
        Guid commentId = await ReadIdAsync(comment);

        using HttpResponseMessage delete = await world.Carol.Client.DeleteAsync($"/sightings/{sightingId}/comments/{commentId}", cancellationToken);

        Assert.Equal(HttpStatusCode.OK, delete.StatusCode);
        Assert.Null(await ReadIdPropertyAsync(delete, "authorId"));
        Assert.Equal([null], await ReadAuthorIdsAsync(world.Alice, sightingId));
        Assert.Equal([null], await ReadAuthorIdsAsync(world.Bob, sightingId));
        Assert.Equal([null], await ReadAuthorIdsAsync(world.Carol, sightingId));
    }

    [Fact]
    public async Task No_admin_lookup_response_carries_an_email_or_an_account_secret()
    {
        World world = await SeedAsync();
        await PostAdminMessageAsync(world.Alice, world.Bob.Id, "Warning", true);
        await BanAsync(world.Alice, world.Bob.Id, null, "Spam");
        using HttpResponseMessage search = await world.Alice.Client.GetAsync("/admin/users", cancellationToken);
        using HttpResponseMessage detail = await world.Alice.Client.GetAsync($"/admin/users/{world.Bob.Id}", cancellationToken);
        using HttpResponseMessage threads = await world.Alice.Client.GetAsync("/admin/threads", cancellationToken);
        List<string> bodies =
        [
            await search.Content.ReadAsStringAsync(cancellationToken),
            await detail.Content.ReadAsStringAsync(cancellationToken),
            await threads.Content.ReadAsStringAsync(cancellationToken)
        ];
        string[] forbidden =
        [
            "email",
            "userName",
            "normalized",
            "passwordHash",
            "securityStamp",
            "concurrencyStamp",
            "lockout",
            "bannedBy",
            "liftedBy",
            "createUser",
            "updateUser",
            aliceEmail,
            bobEmail,
            carolEmail,
            daveEmail,
            world.Alice.Id.ToString("D")
        ];

        Assert.Equal(HttpStatusCode.OK, search.StatusCode);
        Assert.Equal(HttpStatusCode.OK, detail.StatusCode);
        Assert.Equal(HttpStatusCode.OK, threads.StatusCode);

        foreach (string needle in forbidden)
        {
            Assert.DoesNotContain(needle, bodies[1], StringComparison.OrdinalIgnoreCase);
            Assert.DoesNotContain(needle, bodies[2], StringComparison.OrdinalIgnoreCase);

            if (needle != world.Alice.Id.ToString("D"))
                Assert.DoesNotContain(needle, bodies[0], StringComparison.OrdinalIgnoreCase);
        }
    }

    [Fact]
    public async Task Failures_are_logged_at_the_mapped_levels()
    {
        World world = await SeedAsync();
        factory.ClearLogs();

        using HttpResponseMessage forbidden = await world.Carol.Client.GetAsync("/admin/users", cancellationToken);
        List<FakeLogRecord> forbiddenLogs = ControllerLogs();
        factory.ClearLogs();
        using HttpResponseMessage threadsForbidden = await world.Carol.Client.GetAsync("/admin/threads", cancellationToken);
        List<FakeLogRecord> threadsForbiddenLogs = ControllerLogs();
        factory.ClearLogs();
        using HttpResponseMessage unknown = await world.Alice.Client.GetAsync($"/admin/users/{Guid.NewGuid()}", cancellationToken);
        List<FakeLogRecord> unknownLogs = ControllerLogs();
        factory.ClearLogs();
        using HttpResponseMessage invalidPage = await world.Alice.Client.GetAsync("/admin/users?page=0", cancellationToken);
        List<FakeLogRecord> invalidPageLogs = ControllerLogs();
        factory.ClearLogs();
        using HttpResponseMessage invalidPageSize = await world.Alice.Client.GetAsync("/admin/users?pageSize=15", cancellationToken);
        List<FakeLogRecord> invalidPageSizeLogs = ControllerLogs();

        Assert.Equal(HttpStatusCode.Forbidden, forbidden.StatusCode);
        FakeLogRecord forbiddenLog = Assert.Single(forbiddenLogs);
        Assert.Equal(LogLevel.Warning, forbiddenLog.Level);
        Assert.Contains("admin/users", forbiddenLog.Message, StringComparison.Ordinal);
        Assert.Equal(HttpStatusCode.Forbidden, threadsForbidden.StatusCode);
        FakeLogRecord threadsForbiddenLog = Assert.Single(threadsForbiddenLogs);
        Assert.Equal(LogLevel.Warning, threadsForbiddenLog.Level);
        Assert.Contains("admin/threads", threadsForbiddenLog.Message, StringComparison.Ordinal);
        Assert.Equal(HttpStatusCode.NotFound, unknown.StatusCode);
        Assert.Equal(LogLevel.Information, Assert.Single(unknownLogs).Level);
        Assert.Equal(HttpStatusCode.BadRequest, invalidPage.StatusCode);
        FakeLogRecord invalidPageLog = Assert.Single(invalidPageLogs);
        Assert.Equal(LogLevel.Warning, invalidPageLog.Level);
        Assert.Contains("InvalidPage", invalidPageLog.Message, StringComparison.Ordinal);
        Assert.Equal(HttpStatusCode.BadRequest, invalidPageSize.StatusCode);
        FakeLogRecord invalidPageSizeLog = Assert.Single(invalidPageSizeLogs);
        Assert.Equal(LogLevel.Warning, invalidPageSizeLog.Level);
        Assert.Contains("InvalidPageSize", invalidPageSizeLog.Message, StringComparison.Ordinal);
    }

    public void Dispose()
    {
        foreach (TestUser user in users)
            user.Dispose();

        factory.Dispose();
    }

    private static IReadOnlyList<SightingRead> SightingReads(Guid sightingId)
    {
        return
        [
            new SightingRead(HttpMethod.Get, $"/sightings/{sightingId}", null, null),
            new SightingRead(HttpMethod.Get, "/sightings/nearby?latitude=52.2297&longitude=21.0122", null, "items"),
            new SightingRead(HttpMethod.Post, "/sightings/list", new { latitude, longitude }, "items")
        ];
    }

    private static string NormalizedCacheControl(HttpResponseMessage response)
    {
        return string.Join(", ", response.Headers.CacheControl!.ToString().Split(',').Select(part => part.Trim()).Order(StringComparer.Ordinal));
    }

    private static Guid? ToNullableGuid(JsonElement element)
    {
        if (element.ValueKind == JsonValueKind.Null)
            return null;

        return element.GetGuid();
    }

    private List<FakeLogRecord> ControllerLogs()
    {
        return factory.Logs.GetSnapshot()
            .Where(record => record.Category is not null && record.Category.StartsWith("PigeonWatch.WebApi.Controllers.Admin", StringComparison.Ordinal))
            .ToList();
    }

    private async Task<World> SeedAsync()
    {
        TestUser alice = Track(await factory.CreateAdminAsync(aliceEmail, password, aliceDisplayName, cancellationToken));
        TestUser bob = Track(await factory.CreateUserAsync(bobEmail, password, bobDisplayName, cancellationToken));
        TestUser carol = Track(await factory.CreateUserAsync(carolEmail, password, carolDisplayName, cancellationToken));
        TestUser dave = Track(await factory.CreateUserAsync(daveEmail, password, daveDisplayName, cancellationToken));

        return new World(alice, bob, carol, dave);
    }

    private TestUser Track(TestUser user)
    {
        users.Add(user);

        return user;
    }

    private async Task<HttpResponseMessage> PostSightingAsync(TestUser user)
    {
        using MultipartFormDataContent content = SightingForm.Content(SightingForm.Fields(1, 2, latitude, longitude));
        HttpResponseMessage response = await user.Client.PostAsync("/sightings", content, cancellationToken);

        return response;
    }

    private async Task<Guid> PostAdminMessageAsync(TestUser admin, Guid userId, string text, bool isWarning)
    {
        Guid messageId = await admin.PostAdminMessageAsync(userId, text, isWarning, cancellationToken);
        clock.Advance(TimeSpan.FromSeconds(1));

        return messageId;
    }

    private async Task AcknowledgeAsync(TestUser member, Guid messageId)
    {
        using HttpResponseMessage response = await member.Client.PostAsync($"/admin-thread/messages/{messageId}/acknowledge", null, cancellationToken);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
    }

    private async Task BanAsync(TestUser admin, Guid userId, DateTimeOffset? endsAt, string reason)
    {
        object body = endsAt is null ? new { reason } : new { endsAt = endsAt.Value.ToString("O"), reason };
        using HttpResponseMessage response = await admin.Client.PostAsJsonAsync($"/admin/users/{userId}/ban", body, cancellationToken);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
    }

    private async Task UnbanAsync(TestUser admin, Guid userId)
    {
        using HttpResponseMessage response = await admin.Client.PostAsync($"/admin/users/{userId}/unban", null, cancellationToken);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
    }

    private async Task<Guid> ReadIdAsync(HttpResponseMessage response)
    {
        string body = await response.Content.ReadAsStringAsync(cancellationToken);

        Assert.True(response.IsSuccessStatusCode, $"Expected a success status but got {(int)response.StatusCode}: {body}");

        using JsonDocument document = JsonDocument.Parse(body);

        return document.RootElement.GetProperty("id").GetGuid();
    }

    private async Task<Guid?> ReadIdPropertyAsync(HttpResponseMessage response, string property)
    {
        string body = await response.Content.ReadAsStringAsync(cancellationToken);
        using JsonDocument document = JsonDocument.Parse(body);

        return ToNullableGuid(document.RootElement.GetProperty(property));
    }

    private async Task<List<Guid?>> ReadReporterIdsAsync(TestUser user, SightingRead read)
    {
        using HttpRequestMessage request = new(read.Method, read.Uri);

        if (read.Body is not null)
            request.Content = JsonContent.Create(read.Body);

        using HttpResponseMessage response = await user.Client.SendAsync(request, cancellationToken);
        string body = await response.Content.ReadAsStringAsync(cancellationToken);

        Assert.True(response.StatusCode == HttpStatusCode.OK, $"{read.Uri} answered {(int)response.StatusCode}: {body}");

        using JsonDocument document = JsonDocument.Parse(body);
        IEnumerable<JsonElement> sightings = read.ItemsProperty is null
            ? [document.RootElement]
            : document.RootElement.GetProperty(read.ItemsProperty).EnumerateArray();

        return sightings.Select(sighting => ToNullableGuid(sighting.GetProperty("reporterId"))).ToList();
    }

    private async Task<List<Guid?>> ReadAuthorIdsAsync(TestUser user, Guid sightingId)
    {
        using HttpResponseMessage response = await user.Client.GetAsync($"/sightings/{sightingId}/comments", cancellationToken);
        string body = await response.Content.ReadAsStringAsync(cancellationToken);

        Assert.True(response.StatusCode == HttpStatusCode.OK, $"comments answered {(int)response.StatusCode}: {body}");

        using JsonDocument document = JsonDocument.Parse(body);

        return document.RootElement
            .GetProperty("items")
            .EnumerateArray()
            .Select(comment => ToNullableGuid(comment.GetProperty("authorId")))
            .ToList();
    }

    private async Task<string[]> ReadErrorCodesAsync(HttpResponseMessage response)
    {
        using HttpClient client = factory.CreateApiClient();
        string[] codes = await new AccountApiClient(client).ReadErrorCodesAsync(response, cancellationToken);

        return codes;
    }

    private async Task<UserPageView> ReadUserPageAsync(HttpResponseMessage response)
    {
        string body = await response.Content.ReadAsStringAsync(cancellationToken);

        Assert.True(response.StatusCode == HttpStatusCode.OK, $"Expected 200 but got {(int)response.StatusCode}: {body}");

        using JsonDocument document = JsonDocument.Parse(body);
        List<UserItemView> items = document.RootElement
            .GetProperty("items")
            .EnumerateArray()
            .Select(item =>
            {
                JsonElement banEndsAt = item.GetProperty("banEndsAt");

                return new UserItemView(
                    item.GetProperty("id").GetGuid(),
                    item.GetProperty("displayName").GetString()!,
                    item.GetProperty("isAdmin").GetBoolean(),
                    item.GetProperty("isBanned").GetBoolean(),
                    banEndsAt.ValueKind == JsonValueKind.Null ? null : banEndsAt.GetDateTimeOffset(),
                    item.GetProperty("warningCount").GetInt32());
            })
            .ToList();

        return new UserPageView(items, document.RootElement.GetProperty("totalCount").GetInt32());
    }

    private async Task<ThreadPageView> ReadThreadPageAsync(HttpResponseMessage response)
    {
        string body = await response.Content.ReadAsStringAsync(cancellationToken);

        Assert.True(response.StatusCode == HttpStatusCode.OK, $"Expected 200 but got {(int)response.StatusCode}: {body}");

        using JsonDocument document = JsonDocument.Parse(body);
        List<ThreadItemView> items = document.RootElement
            .GetProperty("items")
            .EnumerateArray()
            .Select(item => new ThreadItemView(
                item.GetProperty("userId").GetGuid(),
                item.GetProperty("displayName").GetString()!,
                item.GetProperty("lastMessageAt").GetDateTimeOffset().UtcDateTime,
                item.GetProperty("hasUnread").GetBoolean()))
            .ToList();

        return new ThreadPageView(items, document.RootElement.GetProperty("totalCount").GetInt32());
    }

    private sealed record World(TestUser Alice, TestUser Bob, TestUser Carol, TestUser Dave);

    private sealed record SightingRead(HttpMethod Method, string Uri, object? Body, string? ItemsProperty);

    private sealed record UserItemView(Guid Id, string DisplayName, bool IsAdmin, bool IsBanned, DateTimeOffset? BanEndsAt, int WarningCount);

    private sealed record UserPageView(IReadOnlyList<UserItemView> Items, int TotalCount);

    private sealed record ThreadItemView(Guid UserId, string DisplayName, DateTime LastMessageAt, bool HasUnread);

    private sealed record ThreadPageView(IReadOnlyList<ThreadItemView> Items, int TotalCount);
}
