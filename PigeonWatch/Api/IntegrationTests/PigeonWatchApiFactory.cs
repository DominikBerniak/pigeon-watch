using System.Globalization;
using System.Net.Http.Headers;
using System.Text.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Logging.Testing;
using PigeonWatch.BusinessObjects;
using PigeonWatch.Data;
using PigeonWatch.Data.Identity;
using PigeonWatch.Data.Storage;
using PigeonWatch.WebApi.Host;

namespace PigeonWatch.IntegrationTests;

public sealed class PigeonWatchApiFactory(
    TimeProvider? timeProvider = null,
    CultureInfo? requestCulture = null,
    int? sightingEditPermitLimit = PigeonWatchApiFactory.SharedSightingEditPermitLimit,
    IReadOnlyList<string>? adminEmails = null,
    IPasswordHasher<ApplicationUser>? passwordHasher = null) : WebApplicationFactory<Program>
{
    public const int SharedSightingEditPermitLimit = 1000;

    private readonly SqliteConnection connection = OpenConnection();
    private readonly FakeLogCollector logs = new();
    private readonly InMemorySightingPhotoStore photoStore = new();
    private int nextClientNumber;

    public FakeLogCollector Logs
    {
        get
        {
            return logs;
        }
    }

    public InMemorySightingPhotoStore PhotoStore
    {
        get
        {
            return photoStore;
        }
    }

    public HttpClient CreateApiClient(string? clientAddress = null)
    {
        HttpClient client = CreateClient();
        string address = clientAddress ?? NextClientAddress();
        client.DefaultRequestHeaders.Add(ClientAddressStartupFilter.HeaderName, address);

        return client;
    }

    public async Task<HttpResponseMessage> SendFromFreshAddressAsync(
        HttpRequestMessage request,
        string? accessToken = null,
        CancellationToken cancellationToken = default)
    {
        using HttpClient client = CreateApiClient();

        if (accessToken is not null)
            request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", accessToken);

        HttpResponseMessage response = await client.SendAsync(request, cancellationToken);

        return response;
    }

    public async Task<TestUser> CreateUserAsync(string email, string password, string displayName, CancellationToken cancellationToken = default)
    {
        using HttpClient setupClient = CreateApiClient();
        AccountApiClient accounts = new(setupClient);

        HttpResponseMessage register = await accounts.RegisterAsync(email, password, displayName, cancellationToken);
        register.EnsureSuccessStatusCode();

        TestUser user = await LogInAsync(email, password, displayName, cancellationToken);

        return user;
    }

    public async Task<TestUser> CreateAdminAsync(string email, string password, string displayName, CancellationToken cancellationToken = default)
    {
        using (TestUser registered = await CreateUserAsync(email, password, displayName, cancellationToken))
        {
            await Services.GetRequiredService<AdminRoleBootstrapper>().RunAsync(cancellationToken);
        }

        TestUser admin = await LogInAsync(email, password, displayName, cancellationToken);
        IReadOnlyList<string> roles = await ReadRolesAsync(admin.AccessToken, cancellationToken);

        if (!roles.Contains(RoleNames.Admin))
            throw new InvalidOperationException($"The token of {email} carries no {RoleNames.Admin} role; pass the email in the factory's adminEmails.");

        return admin;
    }

    public async Task<IReadOnlyList<string>> ReadRolesAsync(string accessToken, CancellationToken cancellationToken = default)
    {
        using HttpRequestMessage request = new(HttpMethod.Get, "/configuration/general");
        using HttpResponseMessage response = await SendFromFreshAddressAsync(request, accessToken, cancellationToken);
        response.EnsureSuccessStatusCode();

        string body = await response.Content.ReadAsStringAsync(cancellationToken);
        using JsonDocument document = JsonDocument.Parse(body);
        List<string> roles = document.RootElement
            .GetProperty("currentUser")
            .GetProperty("roles")
            .EnumerateArray()
            .Select(role => role.GetString()!)
            .ToList();

        return roles;
    }

    public int CountUserAccounts()
    {
        using SqliteCommand command = connection.CreateCommand();
        command.CommandText = "SELECT COUNT(*) FROM USER_ACCOUNT";
        int count = Convert.ToInt32(command.ExecuteScalar());

        return count;
    }

    public int CountSightings()
    {
        using SqliteCommand command = connection.CreateCommand();
        command.CommandText = "SELECT COUNT(*) FROM SIGHTING";
        int count = Convert.ToInt32(command.ExecuteScalar());

        return count;
    }

    public string? ReadPhotoBlobName(Guid sightingId)
    {
        using SqliteCommand command = connection.CreateCommand();
        command.CommandText = "SELECT PHOTO_BLOB_NAME FROM SIGHTING WHERE ID = $id";
        command.Parameters.AddWithValue("$id", sightingId);
        object? value = command.ExecuteScalar();

        return value is null or DBNull ? null : (string)value;
    }

    public Guid? ReadSightingRemovedBy(Guid sightingId)
    {
        using SqliteCommand command = connection.CreateCommand();
        command.CommandText = "SELECT REMOVED_BY FROM SIGHTING WHERE ID = $id";
        command.Parameters.AddWithValue("$id", sightingId);
        object? value = command.ExecuteScalar();

        return value is null or DBNull ? null : Guid.Parse((string)value);
    }

    public IReadOnlyList<UserBanRow> ReadUserBans(Guid userId)
    {
        using SqliteCommand command = connection.CreateCommand();
        command.CommandText = "SELECT REASON, LIFTED_AT, BANNED_BY, LIFTED_BY FROM USER_BAN WHERE USER_ID = $id";
        command.Parameters.AddWithValue("$id", userId);
        using SqliteDataReader reader = command.ExecuteReader();
        List<UserBanRow> rows = [];

        while (reader.Read())
        {
            rows.Add(new UserBanRow(
                reader.GetString(0),
                !reader.IsDBNull(1),
                Guid.Parse(reader.GetString(2)),
                reader.IsDBNull(3) ? null : Guid.Parse(reader.GetString(3))));
        }

        return rows;
    }

    public int DeleteUserAccount(Guid id)
    {
        using SqliteCommand command = connection.CreateCommand();
        command.CommandText = "DELETE FROM USER_ACCOUNT WHERE ID = $id";
        command.Parameters.AddWithValue("$id", id);
        int affected = command.ExecuteNonQuery();

        return affected;
    }

    public int ExpireLockout(string email)
    {
        using SqliteCommand command = connection.CreateCommand();
        command.CommandText = "UPDATE USER_ACCOUNT SET LOCKOUT_END = '2000-01-01 00:00:00+00:00' WHERE NORMALIZED_EMAIL = $email";
        command.Parameters.AddWithValue("$email", email.ToUpperInvariant());
        int affected = command.ExecuteNonQuery();

        return affected;
    }

    public void ClearLogs()
    {
        logs.Clear();
    }

    public void CloseDatabase()
    {
        connection.Close();
    }

    public IReadOnlyList<AuditUsers> ReadUserAccountAuditUsers()
    {
        return ReadAuditUsers("USER_ACCOUNT");
    }

    public IReadOnlyList<AuditUsers> ReadSightingAuditUsers()
    {
        return ReadAuditUsers("SIGHTING");
    }

    public IReadOnlyList<AuditUsers> ReadSightingThreadAuditUsers()
    {
        return ReadAuditUsers("SIGHTING_THREAD");
    }

    public IReadOnlyList<AuditUsers> ReadSightingMessageAuditUsers()
    {
        return ReadAuditUsers("SIGHTING_MESSAGE");
    }

    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        builder.ConfigureLogging(logging => logging.AddProvider(new FakeLoggerProvider(logs)));

        if (sightingEditPermitLimit is not null)
            builder.UseSetting("RateLimiting:SightingEditPermitLimit", sightingEditPermitLimit.Value.ToString(CultureInfo.InvariantCulture));

        builder.ConfigureAppConfiguration(configuration => configuration.AddInMemoryCollection(new Dictionary<string, string?>
        {
            ["BlobStorage:ServiceUri"] = "https://pigeonwatchtests.blob.core.windows.net",
            ["BlobStorage:ContainerName"] = "sighting-photos",
            ["BlobStorage:LocalDirectory"] = null,
        }));

        if (adminEmails is not null)
            builder.ConfigureAppConfiguration(configuration => configuration.AddInMemoryCollection(AdminEmailSettings(adminEmails)));

        builder.ConfigureServices(services =>
        {
            services.RemoveAll<DbContextOptions<PigeonWatchDbContext>>();
            services.RemoveAll<IDbContextOptionsConfiguration<PigeonWatchDbContext>>();

            services.AddDbContext<PigeonWatchDbContext>((serviceProvider, options) =>
                options
                    .AddInterceptors(serviceProvider.GetServices<ISaveChangesInterceptor>())
                    .UseSqlite(connection));

            List<ServiceDescriptor> bootstrapWorkers = services
                .Where(descriptor => descriptor.ServiceType == typeof(IHostedService) && descriptor.ImplementationType == typeof(AdminRoleBootstrapWorker))
                .ToList();

            foreach (ServiceDescriptor bootstrapWorker in bootstrapWorkers)
                services.Remove(bootstrapWorker);

            services.AddTransient<IStartupFilter, ClientAddressStartupFilter>();
            services.AddTransient<IStartupFilter, RequestBodySizeStartupFilter>();

            if (requestCulture is not null)
                services.AddTransient<IStartupFilter>(_ => new RequestCultureStartupFilter(requestCulture));

            services.RemoveAll<ISightingPhotoStore>();
            services.AddSingleton<ISightingPhotoStore>(photoStore);

            if (timeProvider is not null)
            {
                services.RemoveAll<TimeProvider>();
                services.AddSingleton(timeProvider);
            }

            if (passwordHasher is not null)
            {
                services.RemoveAll<IPasswordHasher<ApplicationUser>>();
                services.AddSingleton(passwordHasher);
            }
        });
    }

    protected override IHost CreateHost(IHostBuilder builder)
    {
        IHost host = base.CreateHost(builder);

        using IServiceScope scope = host.Services.CreateScope();
        PigeonWatchDbContext db = scope.ServiceProvider.GetRequiredService<PigeonWatchDbContext>();
        db.Database.EnsureCreated();

        return host;
    }

    protected override void Dispose(bool disposing)
    {
        base.Dispose(disposing);

        if (disposing)
            connection.Dispose();
    }

    private static SqliteConnection OpenConnection()
    {
        SqliteConnection openedConnection = new("DataSource=:memory:");
        openedConnection.Open();

        return openedConnection;
    }

    private static Dictionary<string, string?> AdminEmailSettings(IReadOnlyList<string> emails)
    {
        Dictionary<string, string?> settings = [];

        for (int index = 0; index < emails.Count; index++)
            settings[$"{ModerationOptions.SectionName}:{nameof(ModerationOptions.AdminEmails)}:{index}"] = emails[index];

        return settings;
    }

    private async Task<TestUser> LogInAsync(string email, string password, string displayName, CancellationToken cancellationToken = default)
    {
        using HttpClient loginClient = CreateApiClient();
        AccountApiClient accounts = new(loginClient);

        HttpResponseMessage login = await accounts.LoginAsync(email, password, cancellationToken);
        login.EnsureSuccessStatusCode();

        string loginBody = await login.Content.ReadAsStringAsync(cancellationToken);
        using JsonDocument tokens = JsonDocument.Parse(loginBody);
        string accessToken = tokens.RootElement.GetProperty("accessToken").GetString()!;
        string refreshToken = tokens.RootElement.GetProperty("refreshToken").GetString()!;

        using HttpRequestMessage generalRequest = new(HttpMethod.Get, "/configuration/general");
        HttpResponseMessage general = await SendFromFreshAddressAsync(generalRequest, accessToken, cancellationToken);
        general.EnsureSuccessStatusCode();

        string generalBody = await general.Content.ReadAsStringAsync(cancellationToken);
        using JsonDocument currentUser = JsonDocument.Parse(generalBody);
        Guid id = currentUser.RootElement.GetProperty("currentUser").GetProperty("id").GetGuid();

        HttpClient client = CreateApiClient();
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", accessToken);

        return new TestUser(email, password, displayName, id, accessToken, refreshToken, client);
    }

    private string NextClientAddress()
    {
        int number = Interlocked.Increment(ref nextClientNumber);

        return $"10.{(number >> 16) & 255}.{(number >> 8) & 255}.{number & 255}";
    }

    private List<AuditUsers> ReadAuditUsers(string tableName)
    {
        using SqliteCommand command = connection.CreateCommand();
        command.CommandText = $"SELECT CREATE_USER, UPDATE_USER FROM {tableName}";
        using SqliteDataReader reader = command.ExecuteReader();
        List<AuditUsers> rows = [];

        while (reader.Read())
            rows.Add(new AuditUsers(reader.GetString(0), reader.GetString(1)));

        return rows;
    }
}
