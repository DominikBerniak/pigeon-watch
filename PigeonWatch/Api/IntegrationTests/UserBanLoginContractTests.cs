using System.Net;
using System.Net.Http.Json;
using System.Text.Json;

namespace PigeonWatch.IntegrationTests;

public sealed class UserBanLoginContractTests : IDisposable
{
    private const string adminEmail = "admin.banlogin@example.com";
    private const string adminDisplayName = "AdminBanLogin";
    private const string bobEmail = "bob.banlogin@example.net";
    private const string bobDisplayName = "BobBanLogin";
    private const string carolEmail = "carol.banlogin@example.org";
    private const string carolDisplayName = "CarolBanLogin";
    private const string unknownEmail = "nobody.banlogin@example.org";
    private const string password = "Passw0rd!banlogin1";
    private const string wrongPassword = "Passw0rd!wrong1";
    private const string reason = "Posted false sightings";

    private readonly ManualTimeProvider clock = new(DateTimeOffset.FromUnixTimeSeconds(DateTimeOffset.UtcNow.ToUnixTimeSeconds()));
    private readonly CountingPasswordHasher passwordHasher = new();
    private readonly PigeonWatchApiFactory factory;
    private readonly List<TestUser> users = [];
    private readonly CancellationToken cancellationToken = TestContext.Current.CancellationToken;

    public UserBanLoginContractTests()
    {
        factory = new PigeonWatchApiFactory(clock, adminEmails: [adminEmail], passwordHasher: passwordHasher);
    }

    [Fact]
    public async Task Correct_password_of_a_banned_user_answers_banned_with_the_end_and_the_reason_and_no_tokens()
    {
        World world = await SeedAsync();
        DateTimeOffset endsAt = clock.GetUtcNow().AddDays(7);
        using HttpResponseMessage ban = await BanAsync(world, endsAt);

        using HttpResponseMessage login = await LoginAsync(bobEmail, password);
        string body = await login.Content.ReadAsStringAsync(cancellationToken);
        using JsonDocument problem = JsonDocument.Parse(body);

        Assert.Equal(HttpStatusCode.OK, ban.StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, login.StatusCode);
        Assert.Equal("Banned", problem.RootElement.GetProperty("detail").GetString());
        Assert.Equal(endsAt.UtcDateTime, problem.RootElement.GetProperty("bannedUntil").GetDateTimeOffset().UtcDateTime);
        Assert.Equal(reason, problem.RootElement.GetProperty("reason").GetString());
        Assert.False(problem.RootElement.TryGetProperty("accessToken", out JsonElement _));
        Assert.False(problem.RootElement.TryGetProperty("refreshToken", out JsonElement _));
        Assert.DoesNotContain(bobEmail, body, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain(adminEmail, body, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task Permanent_ban_answers_a_null_end()
    {
        World world = await SeedAsync();
        using HttpResponseMessage ban = await BanAsync(world, null);

        using HttpResponseMessage login = await LoginAsync(bobEmail, password);
        using JsonDocument problem = JsonDocument.Parse(await login.Content.ReadAsStringAsync(cancellationToken));

        Assert.Equal(HttpStatusCode.OK, ban.StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, login.StatusCode);
        Assert.Equal("Banned", problem.RootElement.GetProperty("detail").GetString());
        Assert.Equal(JsonValueKind.Null, problem.RootElement.GetProperty("bannedUntil").ValueKind);
        Assert.Equal(reason, problem.RootElement.GetProperty("reason").GetString());
    }

    [Fact]
    public async Task Wrong_password_of_a_banned_user_gets_the_generic_answer_without_the_ban()
    {
        World world = await SeedAsync();
        using HttpResponseMessage ban = await BanAsync(world, clock.GetUtcNow().AddDays(7));

        using HttpResponseMessage bannedWrong = await LoginAsync(bobEmail, wrongPassword);
        string bannedWrongBody = await AccountApiClient.ReadBodyWithoutTraceIdAsync(bannedWrong, cancellationToken);
        using HttpResponseMessage memberWrong = await LoginAsync(carolEmail, wrongPassword);
        string memberWrongBody = await AccountApiClient.ReadBodyWithoutTraceIdAsync(memberWrong, cancellationToken);
        using JsonDocument problem = JsonDocument.Parse(bannedWrongBody);

        Assert.Equal(HttpStatusCode.OK, ban.StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, bannedWrong.StatusCode);
        Assert.NotEqual("Banned", problem.RootElement.GetProperty("detail").GetString());
        Assert.False(problem.RootElement.TryGetProperty("bannedUntil", out JsonElement _));
        Assert.False(problem.RootElement.TryGetProperty("reason", out JsonElement _));
        Assert.DoesNotContain(reason, bannedWrongBody, StringComparison.Ordinal);
        Assert.Equal(memberWrongBody, bannedWrongBody);
    }

    [Fact]
    public async Task Wrong_password_of_a_banned_user_is_verified_once_like_any_member()
    {
        World world = await SeedAsync();
        using HttpResponseMessage ban = await BanAsync(world, clock.GetUtcNow().AddDays(7));

        passwordHasher.Reset();
        using HttpResponseMessage bannedWrong = await LoginAsync(bobEmail, wrongPassword);
        int bannedVerifications = passwordHasher.Verifications;
        passwordHasher.Reset();
        using HttpResponseMessage memberWrong = await LoginAsync(carolEmail, wrongPassword);
        int memberVerifications = passwordHasher.Verifications;

        Assert.Equal(HttpStatusCode.OK, ban.StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, bannedWrong.StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, memberWrong.StatusCode);
        Assert.Equal(1, memberVerifications);
        Assert.Equal(memberVerifications, bannedVerifications);
    }

    [Fact]
    public async Task Unregistered_email_gets_the_generic_answer()
    {
        World world = await SeedAsync();
        using HttpResponseMessage ban = await BanAsync(world, clock.GetUtcNow().AddDays(7));

        using HttpResponseMessage unknown = await LoginAsync(unknownEmail, password);
        string unknownBody = await AccountApiClient.ReadBodyWithoutTraceIdAsync(unknown, cancellationToken);
        using HttpResponseMessage bannedWrong = await LoginAsync(bobEmail, wrongPassword);
        string bannedWrongBody = await AccountApiClient.ReadBodyWithoutTraceIdAsync(bannedWrong, cancellationToken);

        Assert.Equal(HttpStatusCode.OK, ban.StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, unknown.StatusCode);
        Assert.Equal(bannedWrongBody, unknownBody);
        Assert.DoesNotContain("bannedUntil", unknownBody, StringComparison.Ordinal);
    }

    [Fact]
    public async Task Locked_out_banned_user_gets_locked_out_and_not_the_ban()
    {
        World world = await SeedAsync();
        using HttpResponseMessage ban = await BanAsync(world, clock.GetUtcNow().AddDays(7));

        for (int attemptNumber = 0; attemptNumber < 5; attemptNumber++)
        {
            using HttpResponseMessage attempt = await LoginAsync(bobEmail, wrongPassword);

            Assert.Equal(HttpStatusCode.Unauthorized, attempt.StatusCode);
        }

        using HttpResponseMessage locked = await LoginAsync(bobEmail, password);
        string lockedBody = await locked.Content.ReadAsStringAsync(cancellationToken);

        Assert.Equal(HttpStatusCode.OK, ban.StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, locked.StatusCode);
        Assert.Equal("LockedOut", await AccountApiClient.ReadDetailAsync(locked, cancellationToken));
        Assert.DoesNotContain("bannedUntil", lockedBody, StringComparison.Ordinal);
    }

    [Fact]
    public async Task Member_without_a_ban_logs_in_as_before()
    {
        World world = await SeedAsync();
        using HttpResponseMessage ban = await BanAsync(world, clock.GetUtcNow().AddDays(7));

        using HttpResponseMessage login = await LoginAsync(carolEmail, password);
        using JsonDocument tokens = JsonDocument.Parse(await login.Content.ReadAsStringAsync(cancellationToken));

        Assert.Equal(HttpStatusCode.OK, ban.StatusCode);
        Assert.Equal(HttpStatusCode.OK, login.StatusCode);
        Assert.False(string.IsNullOrWhiteSpace(tokens.RootElement.GetProperty("accessToken").GetString()));
    }

    public void Dispose()
    {
        foreach (TestUser user in users)
            user.Dispose();

        factory.Dispose();
    }

    private async Task<HttpResponseMessage> BanAsync(World world, DateTimeOffset? endsAt)
    {
        HttpResponseMessage response = await world.Admin.Client.PostAsJsonAsync($"/admin/users/{world.Bob.Id}/ban", new { endsAt, reason }, cancellationToken);

        return response;
    }

    private async Task<HttpResponseMessage> LoginAsync(string email, string loginPassword)
    {
        using HttpClient client = factory.CreateApiClient();
        HttpResponseMessage response = await new AccountApiClient(client).LoginAsync(email, loginPassword, cancellationToken);

        return response;
    }

    private async Task<World> SeedAsync()
    {
        TestUser admin = Track(await factory.CreateAdminAsync(adminEmail, password, adminDisplayName, cancellationToken));
        TestUser bob = Track(await factory.CreateUserAsync(bobEmail, password, bobDisplayName, cancellationToken));
        TestUser carol = Track(await factory.CreateUserAsync(carolEmail, password, carolDisplayName, cancellationToken));

        return new World(admin, bob, carol);
    }

    private TestUser Track(TestUser user)
    {
        users.Add(user);

        return user;
    }

    private sealed record World(TestUser Admin, TestUser Bob, TestUser Carol);
}
