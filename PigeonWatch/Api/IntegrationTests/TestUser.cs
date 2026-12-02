using System.Net.Http.Json;
using System.Text.Json;

namespace PigeonWatch.IntegrationTests;

public sealed class TestUser(
    string email,
    string password,
    string displayName,
    Guid id,
    string accessToken,
    string refreshToken,
    HttpClient client) : IDisposable
{
    public string Email { get; } = email;

    public string Password { get; } = password;

    public string DisplayName { get; } = displayName;

    public Guid Id { get; } = id;

    public string AccessToken { get; } = accessToken;

    public string RefreshToken { get; } = refreshToken;

    public HttpClient Client { get; } = client;

    public async Task<Guid> CreateSightingAsync(
        int status = 1,
        int criticality = 2,
        double latitude = 52.2297,
        double longitude = 21.0122,
        byte[]? photo = null,
        CancellationToken cancellationToken = default)
    {
        using MultipartFormDataContent content = SightingForm.Content(SightingForm.Fields(status, criticality, latitude, longitude), photo);
        using HttpResponseMessage response = await Client.PostAsync("/sightings", content, cancellationToken);

        response.EnsureSuccessStatusCode();

        string body = await response.Content.ReadAsStringAsync(cancellationToken);
        using JsonDocument document = JsonDocument.Parse(body);
        Guid sightingId = document.RootElement.GetProperty("id").GetGuid();

        return sightingId;
    }

    public async Task<Guid> CreateCommentAsync(Guid sightingId, string text, CancellationToken cancellationToken = default)
    {
        using HttpResponseMessage response = await Client.PostAsJsonAsync($"/sightings/{sightingId}/comments", new { text }, cancellationToken);

        response.EnsureSuccessStatusCode();

        string body = await response.Content.ReadAsStringAsync(cancellationToken);
        using JsonDocument document = JsonDocument.Parse(body);
        Guid commentId = document.RootElement.GetProperty("id").GetGuid();

        return commentId;
    }

    public async Task<Guid> StartThreadAsync(Guid sightingId, string text, CancellationToken cancellationToken = default)
    {
        using HttpResponseMessage response = await Client.PostAsJsonAsync($"/sightings/{sightingId}/threads", new { text }, cancellationToken);

        response.EnsureSuccessStatusCode();

        string body = await response.Content.ReadAsStringAsync(cancellationToken);
        using JsonDocument document = JsonDocument.Parse(body);
        Guid threadId = document.RootElement.GetProperty("thread").GetProperty("id").GetGuid();

        return threadId;
    }

    public async Task ReplyAsync(Guid sightingId, Guid threadId, string text, CancellationToken cancellationToken = default)
    {
        using HttpResponseMessage response = await Client.PostAsJsonAsync($"/sightings/{sightingId}/threads/{threadId}/messages", new { text }, cancellationToken);

        response.EnsureSuccessStatusCode();
    }

    public async Task<Guid> PostAdminMessageAsync(Guid userId, string text, bool isWarning, CancellationToken cancellationToken = default)
    {
        using HttpResponseMessage response = await Client.PostAsJsonAsync($"/admin/users/{userId}/messages", new { text, isWarning }, cancellationToken);

        response.EnsureSuccessStatusCode();

        string body = await response.Content.ReadAsStringAsync(cancellationToken);
        using JsonDocument document = JsonDocument.Parse(body);
        Guid messageId = document.RootElement.GetProperty("id").GetGuid();

        return messageId;
    }

    public async Task<HttpResponseMessage> UpdateSightingAsync(
        Guid sightingId,
        IReadOnlyDictionary<string, string> fields,
        byte[]? photo = null,
        CancellationToken cancellationToken = default)
    {
        using HttpRequestMessage request = SightingForm.UpdateRequest(sightingId, fields, photo);
        HttpResponseMessage response = await Client.SendAsync(request, cancellationToken);

        return response;
    }

    public void Dispose()
    {
        Client.Dispose();
    }
}
