using System.Net;
using System.Net.Http.Json;
using System.Text.Json;

namespace PigeonWatch.IntegrationTests;

public sealed class UserBanContractTests : IDisposable
{
    private const string aliceEmail = "alice.ban@example.com";
    private const string aliceDisplayName = "AliceBan";
    private const string bobEmail = "bob.ban@example.net";
    private const string bobDisplayName = "BobBan";
    private const string carolEmail = "carol.ban@example.org";
    private const string carolDisplayName = "CarolBan";
    private const string secondAdminEmail = "second.admin.ban@example.com";
    private const string secondAdminDisplayName = "SecondAdminBan";
    private const string password = "Passw0rd!ban1";
    private const string reason = "Repeated abusive comments";

    private readonly ManualTimeProvider clock = new(DateTimeOffset.FromUnixTimeSeconds(DateTimeOffset.UtcNow.ToUnixTimeSeconds()));
    private readonly PigeonWatchApiFactory factory;
    private readonly List<TestUser> users = [];
    private readonly CancellationToken cancellationToken = TestContext.Current.CancellationToken;

    public UserBanContractTests()
    {
        factory = new PigeonWatchApiFactory(clock, adminEmails: [aliceEmail, secondAdminEmail]);
    }

    [Fact]
    public async Task Member_cannot_ban_and_nothing_is_written()
    {
        World world = await SeedAsync();

        using HttpResponseMessage ban = await BanAsync(world.Carol, world.Bob.Id, clock.GetUtcNow().AddDays(7), reason);
        using HttpResponseMessage unban = await UnbanAsync(world.Carol, world.Bob.Id);
        HttpStatusCode bobRead = await ReadGeneralStatusAsync(world.Bob.AccessToken);

        Assert.Equal(HttpStatusCode.Forbidden, ban.StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, unban.StatusCode);
        Assert.Empty(factory.ReadUserBans(world.Bob.Id));
        Assert.Equal(HttpStatusCode.OK, bobRead);
    }

    [Fact]
    public async Task Ban_answers_the_ban_state_without_an_email()
    {
        World world = await SeedAsync();
        DateTimeOffset endsAt = clock.GetUtcNow().AddDays(7);

        using HttpResponseMessage ban = await BanAsync(world.Alice, world.Bob.Id, endsAt, reason);
        string body = await ban.Content.ReadAsStringAsync(cancellationToken);
        using JsonDocument state = JsonDocument.Parse(body);
        IReadOnlyList<UserBanRow> rows = factory.ReadUserBans(world.Bob.Id);

        Assert.Equal(HttpStatusCode.OK, ban.StatusCode);
        Assert.Equal("no-store, private", NormalizedCacheControl(ban));
        Assert.True(state.RootElement.GetProperty("isBanned").GetBoolean());
        Assert.Equal(endsAt.UtcDateTime, state.RootElement.GetProperty("endsAt").GetDateTimeOffset().UtcDateTime);
        Assert.Equal(reason, state.RootElement.GetProperty("reason").GetString());
        Assert.Equal(clock.GetUtcNow().UtcDateTime, state.RootElement.GetProperty("bannedAt").GetDateTimeOffset().UtcDateTime);
        UserBanRow row = Assert.Single(rows);
        Assert.Equal(reason, row.Reason);
        Assert.Equal(world.Alice.Id, row.BannedBy);
        Assert.False(row.IsLifted);
        AssertCarriesNoEmail(body, world);
    }

    [Fact]
    public async Task Ban_rejects_the_existing_access_token_at_once()
    {
        World world = await SeedAsync();
        Guid sightingId = await world.Alice.CreateSightingAsync(cancellationToken: cancellationToken);

        using HttpResponseMessage ban = await BanAsync(world.Alice, world.Bob.Id, clock.GetUtcNow().AddDays(7), reason);
        using HttpResponseMessage general = await world.Bob.Client.GetAsync("/configuration/general", cancellationToken);
        using HttpResponseMessage comment = await world.Bob.Client.PostAsJsonAsync($"/sightings/{sightingId}/comments", new { text = "Still here" }, cancellationToken);
        string generalBody = await general.Content.ReadAsStringAsync(cancellationToken);
        HttpStatusCode carolRead = await ReadGeneralStatusAsync(world.Carol.AccessToken);

        Assert.Equal(HttpStatusCode.OK, ban.StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, general.StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, comment.StatusCode);
        Assert.Equal("AccountBanned", await AccountApiClient.ReadDetailAsync(general, cancellationToken));
        Assert.Equal(HttpStatusCode.OK, carolRead);
        AssertCarriesNoEmail(generalBody, world);
    }

    [Fact]
    public async Task Ban_rejects_the_refresh_token()
    {
        World world = await SeedAsync();

        using HttpResponseMessage ban = await BanAsync(world.Alice, world.Bob.Id, clock.GetUtcNow().AddDays(7), reason);
        using HttpResponseMessage refresh = await RefreshAsync(world.Bob.RefreshToken);
        using HttpResponseMessage carolRefresh = await RefreshAsync(world.Carol.RefreshToken);

        Assert.Equal(HttpStatusCode.OK, ban.StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, refresh.StatusCode);
        Assert.Equal(HttpStatusCode.OK, carolRefresh.StatusCode);
    }

    [Fact]
    public async Task Ban_ends_when_the_clock_passes_its_end()
    {
        World world = await SeedAsync();
        DateTimeOffset endsAt = clock.GetUtcNow().AddDays(1);
        using HttpResponseMessage ban = await BanAsync(world.Alice, world.Bob.Id, endsAt, reason);

        using HttpResponseMessage beforeEnd = await LoginAsync(bobEmail, password);
        clock.Advance(TimeSpan.FromDays(1).Add(TimeSpan.FromSeconds(1)));
        using HttpResponseMessage afterEnd = await LoginAsync(bobEmail, password);
        string accessToken = await ReadAccessTokenAsync(afterEnd);
        HttpStatusCode read = await ReadGeneralStatusAsync(accessToken);

        Assert.Equal(HttpStatusCode.OK, ban.StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, beforeEnd.StatusCode);
        Assert.Equal("Banned", await AccountApiClient.ReadDetailAsync(beforeEnd, cancellationToken));
        Assert.Equal(HttpStatusCode.OK, afterEnd.StatusCode);
        Assert.Equal(HttpStatusCode.OK, read);
    }

    [Fact]
    public async Task Unban_lifts_the_ban_and_lets_the_user_log_in_again()
    {
        World world = await SeedAsync();
        using HttpResponseMessage ban = await BanAsync(world.Alice, world.Bob.Id, null, reason);
        using HttpResponseMessage banned = await LoginAsync(bobEmail, password);

        using HttpResponseMessage unban = await UnbanAsync(world.Alice, world.Bob.Id);
        string body = await unban.Content.ReadAsStringAsync(cancellationToken);
        using JsonDocument state = JsonDocument.Parse(body);
        using HttpResponseMessage login = await LoginAsync(bobEmail, password);
        string accessToken = await ReadAccessTokenAsync(login);
        HttpStatusCode read = await ReadGeneralStatusAsync(accessToken);
        UserBanRow row = Assert.Single(factory.ReadUserBans(world.Bob.Id));

        Assert.Equal(HttpStatusCode.OK, ban.StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, banned.StatusCode);
        Assert.Equal(HttpStatusCode.OK, unban.StatusCode);
        Assert.Equal("no-store, private", NormalizedCacheControl(unban));
        Assert.False(state.RootElement.GetProperty("isBanned").GetBoolean());
        Assert.Equal(JsonValueKind.Null, state.RootElement.GetProperty("endsAt").ValueKind);
        Assert.Equal(JsonValueKind.Null, state.RootElement.GetProperty("reason").ValueKind);
        Assert.Equal(JsonValueKind.Null, state.RootElement.GetProperty("bannedAt").ValueKind);
        Assert.Equal(HttpStatusCode.OK, login.StatusCode);
        Assert.Equal(HttpStatusCode.OK, read);
        Assert.True(row.IsLifted);
        Assert.Equal(world.Alice.Id, row.LiftedBy);
        AssertCarriesNoEmail(body, world);
    }

    [Fact]
    public async Task Banning_again_replaces_the_active_ban()
    {
        World world = await SeedAsync();
        DateTimeOffset firstEnd = clock.GetUtcNow().AddDays(3);
        DateTimeOffset secondEnd = clock.GetUtcNow().AddDays(30);
        const string secondReason = "Spam in message threads";
        using HttpResponseMessage first = await BanAsync(world.Alice, world.Bob.Id, firstEnd, reason);
        clock.Advance(TimeSpan.FromMinutes(5));

        using HttpResponseMessage second = await BanAsync(world.Alice, world.Bob.Id, secondEnd, secondReason);
        using JsonDocument state = JsonDocument.Parse(await second.Content.ReadAsStringAsync(cancellationToken));
        using HttpResponseMessage login = await LoginAsync(bobEmail, password);
        using JsonDocument problem = JsonDocument.Parse(await login.Content.ReadAsStringAsync(cancellationToken));
        IReadOnlyList<UserBanRow> rows = factory.ReadUserBans(world.Bob.Id);

        Assert.Equal(HttpStatusCode.OK, first.StatusCode);
        Assert.Equal(HttpStatusCode.OK, second.StatusCode);
        Assert.Equal(secondEnd.UtcDateTime, state.RootElement.GetProperty("endsAt").GetDateTimeOffset().UtcDateTime);
        Assert.Equal(secondReason, state.RootElement.GetProperty("reason").GetString());
        Assert.Equal(2, rows.Count);
        UserBanRow lifted = Assert.Single(rows, row => row.IsLifted);
        UserBanRow active = Assert.Single(rows, row => !row.IsLifted);
        Assert.Equal(reason, lifted.Reason);
        Assert.Equal(world.Alice.Id, lifted.LiftedBy);
        Assert.Equal(secondReason, active.Reason);
        Assert.Equal(HttpStatusCode.Unauthorized, login.StatusCode);
        Assert.Equal(secondReason, problem.RootElement.GetProperty("reason").GetString());
        Assert.Equal(secondEnd.UtcDateTime, problem.RootElement.GetProperty("bannedUntil").GetDateTimeOffset().UtcDateTime);
    }

    [Fact]
    public async Task Banning_another_admin_is_cannot_moderate_admin()
    {
        World world = await SeedAsync();
        TestUser secondAdmin = Track(await factory.CreateAdminAsync(secondAdminEmail, password, secondAdminDisplayName, cancellationToken));

        using HttpResponseMessage ban = await BanAsync(world.Alice, secondAdmin.Id, clock.GetUtcNow().AddDays(7), reason);
        string[] codes = await ReadErrorCodesAsync(ban);

        Assert.Equal(HttpStatusCode.BadRequest, ban.StatusCode);
        Assert.Equal(["CannotModerateAdmin"], codes);
        Assert.Empty(factory.ReadUserBans(secondAdmin.Id));
    }

    [Fact]
    public async Task Banning_oneself_is_cannot_moderate_self()
    {
        World world = await SeedAsync();

        using HttpResponseMessage ban = await BanAsync(world.Alice, world.Alice.Id, clock.GetUtcNow().AddDays(7), reason);
        string[] codes = await ReadErrorCodesAsync(ban);

        Assert.Equal(HttpStatusCode.BadRequest, ban.StatusCode);
        Assert.Equal(["CannotModerateSelf"], codes);
        Assert.Empty(factory.ReadUserBans(world.Alice.Id));
    }

    [Theory]
    [InlineData("")]
    [InlineData("   ")]
    public async Task Empty_or_whitespace_reason_is_ban_reason_required(string emptyReason)
    {
        World world = await SeedAsync();

        using HttpResponseMessage ban = await BanAsync(world.Alice, world.Bob.Id, clock.GetUtcNow().AddDays(7), emptyReason);
        string[] codes = await ReadErrorCodesAsync(ban);

        Assert.Equal(HttpStatusCode.BadRequest, ban.StatusCode);
        Assert.Equal(["BanReasonRequired"], codes);
        Assert.Empty(factory.ReadUserBans(world.Bob.Id));
    }

    [Fact]
    public async Task Reason_over_the_limit_is_a_model_binding_400()
    {
        World world = await SeedAsync();

        using HttpResponseMessage ban = await BanAsync(world.Alice, world.Bob.Id, clock.GetUtcNow().AddDays(7), new string('x', 501));
        string[] codes = await ReadErrorCodesAsync(ban);

        Assert.Equal(HttpStatusCode.BadRequest, ban.StatusCode);
        Assert.Equal(["Reason"], codes);
        Assert.Empty(factory.ReadUserBans(world.Bob.Id));
    }

    [Theory]
    [InlineData(0)]
    [InlineData(-60)]
    public async Task End_at_or_before_now_is_ban_end_in_past(int secondsFromNow)
    {
        World world = await SeedAsync();

        using HttpResponseMessage ban = await BanAsync(world.Alice, world.Bob.Id, clock.GetUtcNow().AddSeconds(secondsFromNow), reason);
        string[] codes = await ReadErrorCodesAsync(ban);

        Assert.Equal(HttpStatusCode.BadRequest, ban.StatusCode);
        Assert.Equal(["BanEndInPast"], codes);
        Assert.Empty(factory.ReadUserBans(world.Bob.Id));
    }

    [Fact]
    public async Task Unknown_user_is_404()
    {
        World world = await SeedAsync();
        Guid unknownId = Guid.NewGuid();

        using HttpResponseMessage ban = await BanAsync(world.Alice, unknownId, clock.GetUtcNow().AddDays(7), reason);
        using HttpResponseMessage unban = await UnbanAsync(world.Alice, unknownId);

        Assert.Equal(HttpStatusCode.NotFound, ban.StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, unban.StatusCode);
    }

    [Fact]
    public async Task Unban_without_an_active_ban_answers_the_unchanged_state()
    {
        World world = await SeedAsync();

        using HttpResponseMessage unban = await UnbanAsync(world.Alice, world.Bob.Id);
        using JsonDocument state = JsonDocument.Parse(await unban.Content.ReadAsStringAsync(cancellationToken));
        HttpStatusCode bobRead = await ReadGeneralStatusAsync(world.Bob.AccessToken);

        Assert.Equal(HttpStatusCode.OK, unban.StatusCode);
        Assert.False(state.RootElement.GetProperty("isBanned").GetBoolean());
        Assert.Equal(JsonValueKind.Null, state.RootElement.GetProperty("endsAt").ValueKind);
        Assert.Empty(factory.ReadUserBans(world.Bob.Id));
        Assert.Equal(HttpStatusCode.OK, bobRead);
    }

    public void Dispose()
    {
        foreach (TestUser user in users)
            user.Dispose();

        factory.Dispose();
    }

    private static string NormalizedCacheControl(HttpResponseMessage response)
    {
        return string.Join(", ", response.Headers.CacheControl!.ToString().Split(',').Select(part => part.Trim()).Order(StringComparer.Ordinal));
    }

    private static void AssertCarriesNoEmail(string body, World world)
    {
        string[] forbidden = [world.Alice.Email, world.Bob.Email, world.Carol.Email];

        foreach (string needle in forbidden)
            Assert.DoesNotContain(needle, body, StringComparison.OrdinalIgnoreCase);
    }

    private async Task<HttpResponseMessage> BanAsync(TestUser admin, Guid userId, DateTimeOffset? endsAt, string banReason)
    {
        HttpResponseMessage response = await admin.Client.PostAsJsonAsync($"/admin/users/{userId}/ban", new { endsAt, reason = banReason }, cancellationToken);

        return response;
    }

    private async Task<HttpResponseMessage> UnbanAsync(TestUser admin, Guid userId)
    {
        HttpResponseMessage response = await admin.Client.PostAsync($"/admin/users/{userId}/unban", null, cancellationToken);

        return response;
    }

    private async Task<HttpResponseMessage> LoginAsync(string email, string loginPassword)
    {
        using HttpClient client = factory.CreateApiClient();
        HttpResponseMessage response = await new AccountApiClient(client).LoginAsync(email, loginPassword, cancellationToken);

        return response;
    }

    private async Task<HttpResponseMessage> RefreshAsync(string refreshToken)
    {
        using HttpRequestMessage request = new(HttpMethod.Post, "/auth/refresh")
        {
            Content = JsonContent.Create(new { refreshToken })
        };
        HttpResponseMessage response = await factory.SendFromFreshAddressAsync(request, null, cancellationToken);

        return response;
    }

    private async Task<HttpStatusCode> ReadGeneralStatusAsync(string accessToken)
    {
        using HttpRequestMessage request = new(HttpMethod.Get, "/configuration/general");
        using HttpResponseMessage response = await factory.SendFromFreshAddressAsync(request, accessToken, cancellationToken);

        return response.StatusCode;
    }

    private async Task<string> ReadAccessTokenAsync(HttpResponseMessage login)
    {
        string body = await login.Content.ReadAsStringAsync(cancellationToken);
        using JsonDocument tokens = JsonDocument.Parse(body);
        string accessToken = tokens.RootElement.GetProperty("accessToken").GetString()!;

        return accessToken;
    }

    private async Task<string[]> ReadErrorCodesAsync(HttpResponseMessage response)
    {
        using HttpClient client = factory.CreateApiClient();
        string[] codes = await new AccountApiClient(client).ReadErrorCodesAsync(response, cancellationToken);

        return codes;
    }

    private async Task<World> SeedAsync()
    {
        TestUser alice = Track(await factory.CreateAdminAsync(aliceEmail, password, aliceDisplayName, cancellationToken));
        TestUser bob = Track(await factory.CreateUserAsync(bobEmail, password, bobDisplayName, cancellationToken));
        TestUser carol = Track(await factory.CreateUserAsync(carolEmail, password, carolDisplayName, cancellationToken));

        return new World(alice, bob, carol);
    }

    private TestUser Track(TestUser user)
    {
        users.Add(user);

        return user;
    }

    private sealed record World(TestUser Alice, TestUser Bob, TestUser Carol);
}
