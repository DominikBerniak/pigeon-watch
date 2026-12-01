using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Logging.Testing;

namespace PigeonWatch.IntegrationTests;

public sealed class ControllerFailureLoggingTests : IDisposable
{
    private const string email = "failure.user@example.com";
    private const string password = "Passw0rd!failure1";
    private const string displayName = "FailureUser";
    private const string adminEmail = "failure.admin@example.com";

    private readonly ManualTimeProvider clock = new(DateTimeOffset.UtcNow);
    private readonly PigeonWatchApiFactory factory;
    private readonly CancellationToken cancellationToken = TestContext.Current.CancellationToken;

    public ControllerFailureLoggingTests()
    {
        factory = new PigeonWatchApiFactory(clock, adminEmails: [adminEmail]);
    }

    [Fact]
    public async Task Token_for_a_deleted_user_logs_a_warning_with_the_user_id_and_returns_the_bare_401()
    {
        using TestUser user = await factory.CreateUserAsync(email, password, displayName, cancellationToken);
        factory.DeleteUserAccount(user.Id);
        factory.ClearLogs();

        using HttpResponseMessage response = await PostSightingAsync(user, ValidSighting());

        FakeLogRecord warning = Assert.Single(factory.Logs.GetSnapshot(), record => record.Level == LogLevel.Warning);
        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
        Assert.Equal(401, await ReadProblemStatusAsync(response));
        Assert.Equal(user.Id.ToString(), ScopeValue(warning, "UserId"));
        Assert.Equal("sightings", State(warning, "Route"));
    }

    [Fact]
    public async Task Invalid_location_logs_a_warning_with_the_error_code_and_returns_the_same_400_body()
    {
        using TestUser user = await factory.CreateUserAsync(email, password, displayName, cancellationToken);
        factory.ClearLogs();

        using HttpResponseMessage response = await PostSightingAsync(user, ValidSighting(latitude: 200));

        FakeLogRecord warning = Assert.Single(factory.Logs.GetSnapshot(), record => record.Level == LogLevel.Warning);
        string[] codes = await new AccountApiClient(user.Client).ReadErrorCodesAsync(response, cancellationToken);
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal(["InvalidLocation"], codes);
        Assert.Equal("InvalidLocation", State(warning, "ErrorCode"));
        Assert.Equal(user.Id.ToString(), ScopeValue(warning, "UserId"));
        Assert.DoesNotContain(email, warning.Message, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task Cooldown_rejection_logs_no_warning_or_error()
    {
        using TestUser user = await factory.CreateUserAsync(email, password, displayName, cancellationToken);
        using HttpResponseMessage first = await PostSightingAsync(user, ValidSighting());
        first.EnsureSuccessStatusCode();
        factory.ClearLogs();

        using HttpResponseMessage second = await PostSightingAsync(user, ValidSighting());

        string[] codes = await new AccountApiClient(user.Client).ReadErrorCodesAsync(second, cancellationToken);
        Assert.Equal(HttpStatusCode.BadRequest, second.StatusCode);
        Assert.Equal(["CooldownActive"], codes);
        Assert.DoesNotContain(factory.Logs.GetSnapshot(), record => record.Level >= LogLevel.Warning);
    }

    [Fact]
    public async Task Missing_sighting_logs_one_information_with_the_id_and_returns_the_same_404()
    {
        using TestUser user = await factory.CreateUserAsync(email, password, displayName, cancellationToken);
        Guid missingId = Guid.NewGuid();
        factory.ClearLogs();

        using HttpResponseMessage response = await user.Client.GetAsync($"/sightings/{missingId}", cancellationToken);

        FakeLogRecord information = Assert.Single(
            factory.Logs.GetSnapshot(),
            record => record.StructuredState?.Any(pair => pair.Key == "SightingId") == true);
        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
        Assert.Equal(404, await ReadProblemStatusAsync(response));
        Assert.Equal(LogLevel.Information, information.Level);
        Assert.Equal(missingId.ToString(), State(information, "SightingId"));
    }

    [Fact]
    public async Task Update_of_another_users_sighting_logs_one_warning_with_the_route_and_returns_403()
    {
        using TestUser owner = await factory.CreateUserAsync(email, password, displayName, cancellationToken);
        using TestUser other = await factory.CreateUserAsync("failure.other@example.com", password, "FailureOther", cancellationToken);
        Guid sightingId = await owner.CreateSightingAsync(cancellationToken: cancellationToken);
        factory.ClearLogs();

        using HttpResponseMessage response = await other.UpdateSightingAsync(sightingId, SightingForm.UpdateFields(), cancellationToken: cancellationToken);

        FakeLogRecord warning = Assert.Single(factory.Logs.GetSnapshot(), record => record.Level >= LogLevel.Warning);
        Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
        Assert.Equal(403, await ReadProblemStatusAsync(response));
        Assert.Equal(LogLevel.Warning, warning.Level);
        Assert.Equal("sightings/{id:guid}", State(warning, "Route"));
        Assert.Equal(other.Id.ToString(), ScopeValue(warning, "UserId"));
        Assert.DoesNotContain(email, warning.Message, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task Ban_by_a_member_logs_one_warning_with_the_route_and_returns_403()
    {
        using TestUser member = await factory.CreateUserAsync(email, password, displayName, cancellationToken);
        using TestUser target = await factory.CreateUserAsync("failure.target@example.com", password, "FailureTarget", cancellationToken);
        factory.ClearLogs();

        using HttpResponseMessage response = await member.Client.PostAsJsonAsync($"/admin/users/{target.Id}/ban", new { reason = "Spam" }, cancellationToken);

        FakeLogRecord warning = Assert.Single(factory.Logs.GetSnapshot(), record => record.Level >= LogLevel.Warning);
        Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
        Assert.Equal(403, await ReadProblemStatusAsync(response));
        Assert.Equal(LogLevel.Warning, warning.Level);
        Assert.Equal("admin/users/{userId:guid}/ban", State(warning, "Route"));
        Assert.Equal(member.Id.ToString(), ScopeValue(warning, "UserId"));
        Assert.Empty(factory.ReadUserBans(target.Id));
    }

    [Fact]
    public async Task Request_of_a_banned_user_logs_one_warning_with_the_route_and_returns_401()
    {
        using TestUser admin = await factory.CreateAdminAsync(adminEmail, password, "FailureAdmin", cancellationToken);
        using TestUser member = await factory.CreateUserAsync(email, password, displayName, cancellationToken);
        using HttpResponseMessage ban = await admin.Client.PostAsJsonAsync($"/admin/users/{member.Id}/ban", new { reason = "Spam" }, cancellationToken);
        factory.ClearLogs();

        using HttpResponseMessage response = await member.Client.GetAsync("/configuration/general", cancellationToken);

        FakeLogRecord warning = Assert.Single(factory.Logs.GetSnapshot(), record => record.Level >= LogLevel.Warning);
        Assert.Equal(HttpStatusCode.OK, ban.StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
        Assert.Equal(401, await ReadProblemStatusAsync(response));
        Assert.Equal(LogLevel.Warning, warning.Level);
        Assert.Equal("Request rejected because the user is banned on {Route}", State(warning, "{OriginalFormat}"));
        Assert.Equal("configuration/general", State(warning, "Route"));
        Assert.Equal(member.Id.ToString(), ScopeValue(warning, "UserId"));
        Assert.DoesNotContain(email, warning.Message, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task Admin_banning_themself_logs_one_warning_with_the_error_code_and_returns_400()
    {
        using TestUser admin = await factory.CreateAdminAsync(adminEmail, password, "FailureAdmin", cancellationToken);
        factory.ClearLogs();

        using HttpResponseMessage response = await admin.Client.PostAsJsonAsync($"/admin/users/{admin.Id}/ban", new { reason = "Spam" }, cancellationToken);

        FakeLogRecord warning = Assert.Single(factory.Logs.GetSnapshot(), record => record.Level >= LogLevel.Warning);
        string[] codes = await new AccountApiClient(admin.Client).ReadErrorCodesAsync(response, cancellationToken);
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal(["CannotModerateSelf"], codes);
        Assert.Equal("CannotModerateSelf", State(warning, "ErrorCode"));
        Assert.Equal("admin/users/{userId:guid}/ban", State(warning, "Route"));
    }

    public void Dispose()
    {
        factory.Dispose();
    }

    private async Task<int> ReadProblemStatusAsync(HttpResponseMessage response)
    {
        string body = await response.Content.ReadAsStringAsync(cancellationToken);
        using JsonDocument problem = JsonDocument.Parse(body);
        int status = problem.RootElement.GetProperty("status").GetInt32();

        return status;
    }

    private async Task<HttpResponseMessage> PostSightingAsync(TestUser user, Dictionary<string, string> fields)
    {
        using MultipartFormDataContent content = SightingForm.Content(fields);
        HttpResponseMessage response = await user.Client.PostAsync("/sightings", content, cancellationToken);

        return response;
    }

    private static Dictionary<string, string> ValidSighting(double latitude = 52.2297)
    {
        return SightingForm.Fields(latitude: latitude, name: "Grey", description: "Limping near the fountain", behaviour: "Cannot fly");
    }

    private static string? State(FakeLogRecord record, string key)
    {
        string? value = record.StructuredState?.FirstOrDefault(pair => pair.Key == key).Value;

        return value;
    }

    private static string? ScopeValue(FakeLogRecord record, string key)
    {
        foreach (object? scope in record.Scopes)
        {
            if (scope is IEnumerable<KeyValuePair<string, object?>> pairs)
            {
                foreach (KeyValuePair<string, object?> pair in pairs)
                {
                    if (pair.Key == key)
                        return pair.Value?.ToString();
                }
            }
        }

        return null;
    }
}
