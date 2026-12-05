using System.Net;
using System.Net.Http.Json;
using System.Text.Json;

namespace PigeonWatch.IntegrationTests;

public sealed class BannedReporterVisibilityContractTests : IDisposable
{
    private const string aliceEmail = "alice.banvisibility@example.org";
    private const string aliceDisplayName = "AliceBanVisibility";
    private const string bobEmail = "bob.banvisibility@example.net";
    private const string bobDisplayName = "BobBanVisibility";
    private const string carolEmail = "carol.banvisibility@example.com";
    private const string carolDisplayName = "CarolBanVisibility";
    private const string password = "Passw0rd!banvisible1";
    private const string reason = "Posting fake sightings";
    private const string sightingRemoved = "SightingRemoved";
    private const string nearbyUri = "/sightings/nearby?latitude=52.2297&longitude=21.0122";
    private const string listUri = "/sightings/list";
    private const double latitude = 52.2297;
    private const double longitude = 21.0122;

    private readonly ManualTimeProvider clock = new(DateTimeOffset.FromUnixTimeSeconds(DateTimeOffset.UtcNow.ToUnixTimeSeconds()));
    private readonly PigeonWatchApiFactory factory;
    private readonly List<TestUser> users = [];
    private readonly CancellationToken cancellationToken = TestContext.Current.CancellationToken;

    public BannedReporterVisibilityContractTests()
    {
        factory = new PigeonWatchApiFactory(clock, adminEmails: [aliceEmail]);
    }

    [Fact]
    public async Task Nearby_and_list_hide_a_banned_reporters_sighting_from_members_and_flag_it_for_the_admin()
    {
        World world = await SeedBannedAsync(clock.GetUtcNow().AddDays(7));

        List<JsonElement> carolNearby = await GetNearbyAsync(world.Carol);
        ListPage carolList = await GetListAsync(world.Carol);

        Assert.Equal([world.CarolSightingId], carolNearby.Select(item => item.GetProperty("id").GetGuid()));
        Assert.False(Assert.Single(carolNearby).GetProperty("isReporterBanned").GetBoolean());
        Assert.Equal([world.CarolSightingId], carolList.Items.Select(item => item.GetProperty("id").GetGuid()));
        Assert.Equal(1, carolList.TotalCount);

        List<JsonElement> aliceNearby = await GetNearbyAsync(world.Alice);
        ListPage aliceList = await GetListAsync(world.Alice);

        Assert.Equal(new[] { world.SightingId, world.CarolSightingId }.Order(), aliceNearby.Select(item => item.GetProperty("id").GetGuid()).Order());
        AssertHiddenByBan(aliceNearby.Single(item => item.GetProperty("id").GetGuid() == world.SightingId));
        Assert.False(aliceNearby.Single(item => item.GetProperty("id").GetGuid() == world.CarolSightingId).GetProperty("isReporterBanned").GetBoolean());
        Assert.Equal(new[] { world.SightingId, world.CarolSightingId }.Order(), aliceList.Items.Select(item => item.GetProperty("id").GetGuid()).Order());
        Assert.Equal(2, aliceList.TotalCount);
        AssertHiddenByBan(aliceList.Items.Single(item => item.GetProperty("id").GetGuid() == world.SightingId));
        Assert.False(aliceList.Items.Single(item => item.GetProperty("id").GetGuid() == world.CarolSightingId).GetProperty("isReporterBanned").GetBoolean());
    }

    [Fact]
    public async Task Detail_photo_thumbnail_and_comments_of_a_banned_reporters_sighting_answer_only_the_admin()
    {
        World world = await SeedBannedAsync(clock.GetUtcNow().AddDays(7));

        using HttpResponseMessage carolDetail = await world.Carol.Client.GetAsync(SightingUri(world.SightingId), cancellationToken);
        using HttpResponseMessage carolPhoto = await world.Carol.Client.GetAsync($"{SightingUri(world.SightingId)}/photo", cancellationToken);
        using HttpResponseMessage carolThumbnail = await world.Carol.Client.GetAsync($"{SightingUri(world.SightingId)}/photo/thumbnail", cancellationToken);
        using HttpResponseMessage carolComments = await world.Carol.Client.GetAsync(CommentsUri(world.SightingId), cancellationToken);
        using HttpResponseMessage carolPost = await PostCommentAsync(world.Carol, world.SightingId, "Hello");

        Assert.Equal(HttpStatusCode.NotFound, carolDetail.StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, carolPhoto.StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, carolThumbnail.StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, carolComments.StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, carolPost.StatusCode);

        using HttpResponseMessage aliceDetail = await world.Alice.Client.GetAsync(SightingUri(world.SightingId), cancellationToken);
        using JsonDocument aliceSighting = await ReadJsonAsync(aliceDetail);
        using HttpResponseMessage alicePhoto = await world.Alice.Client.GetAsync($"{SightingUri(world.SightingId)}/photo", cancellationToken);
        using HttpResponseMessage aliceComments = await world.Alice.Client.GetAsync(CommentsUri(world.SightingId), cancellationToken);
        using HttpResponseMessage alicePost = await PostCommentAsync(world.Alice, world.SightingId, "Admin note");

        Assert.Equal(HttpStatusCode.OK, aliceDetail.StatusCode);
        AssertHiddenByBan(aliceSighting.RootElement);
        Assert.Equal(JsonValueKind.Null, aliceSighting.RootElement.GetProperty("editPermissions").ValueKind);
        Assert.Equal(HttpStatusCode.OK, alicePhoto.StatusCode);
        Assert.Equal(HttpStatusCode.OK, aliceComments.StatusCode);
        await AssertSightingRemovedAsync(world.Alice, alicePost);
    }

    [Fact]
    public async Task Thread_on_a_banned_reporters_sighting_stays_listed_as_removed_and_takes_no_reply()
    {
        World world = await SeedBannedAsync(clock.GetUtcNow().AddDays(7));
        int storedMessages = factory.ReadSightingMessageAuditUsers().Count;

        using HttpResponseMessage inbox = await world.Carol.Client.GetAsync("/threads", cancellationToken);
        using JsonDocument inboxPage = await ReadJsonAsync(inbox);
        using HttpResponseMessage threadList = await world.Carol.Client.GetAsync(ThreadsUri(world.SightingId), cancellationToken);
        using JsonDocument threadPage = await ReadJsonAsync(threadList);
        using HttpResponseMessage messages = await world.Carol.Client.GetAsync(MessagesUri(world.SightingId, world.ThreadId), cancellationToken);
        using JsonDocument messagePage = await ReadJsonAsync(messages);
        using HttpResponseMessage markRead = await world.Carol.Client.PutAsJsonAsync(
            $"{ThreadsUri(world.SightingId)}/{world.ThreadId}/read",
            new { seenAt = clock.GetUtcNow().ToString("O") },
            cancellationToken);
        using HttpResponseMessage reply = await world.Carol.Client.PostAsJsonAsync(MessagesUri(world.SightingId, world.ThreadId), new { text = "Anyone there?" }, cancellationToken);

        Assert.Equal(HttpStatusCode.OK, inbox.StatusCode);
        JsonElement inboxThread = Assert.Single(inboxPage.RootElement.GetProperty("items").EnumerateArray());
        Assert.Equal(world.ThreadId, inboxThread.GetProperty("id").GetGuid());
        Assert.True(inboxThread.GetProperty("isSightingRemoved").GetBoolean());
        Assert.Equal(HttpStatusCode.OK, threadList.StatusCode);
        Assert.True(Assert.Single(threadPage.RootElement.GetProperty("items").EnumerateArray()).GetProperty("isSightingRemoved").GetBoolean());
        Assert.Equal(HttpStatusCode.OK, messages.StatusCode);
        Assert.Equal(2, messagePage.RootElement.GetProperty("totalCount").GetInt32());
        Assert.Equal(HttpStatusCode.NoContent, markRead.StatusCode);
        await AssertSightingRemovedAsync(world.Carol, reply);
        Assert.Equal(storedMessages, factory.ReadSightingMessageAuditUsers().Count);
    }

    [Fact]
    public async Task Unban_returns_every_path_to_the_behaviour_of_a_visible_sighting()
    {
        World world = await SeedBannedAsync(clock.GetUtcNow().AddDays(7));

        using HttpResponseMessage unban = await world.Alice.Client.PostAsync($"/admin/users/{world.Bob.Id}/unban", null, cancellationToken);

        Assert.Equal(HttpStatusCode.OK, unban.StatusCode);
        await AssertVisibleAgainAsync(world);
    }

    [Fact]
    public async Task Ban_expiry_returns_every_path_to_the_behaviour_of_a_visible_sighting()
    {
        DateTimeOffset endsAt = clock.GetUtcNow().AddMinutes(10);
        World world = await SeedBannedAsync(endsAt);

        clock.SetUtcNow(endsAt.AddSeconds(1));

        await AssertVisibleAgainAsync(world);
    }

    [Fact]
    public async Task Removal_of_a_banned_reporters_sighting_stays_after_the_unban()
    {
        World world = await SeedBannedAsync(clock.GetUtcNow().AddDays(7));
        clock.Advance(TimeSpan.FromSeconds(1));
        DateTime removedAt = clock.GetUtcNow().UtcDateTime;
        using HttpResponseMessage remove = await world.Alice.Client.DeleteAsync(SightingUri(world.SightingId), cancellationToken);
        using JsonDocument removed = await ReadJsonAsync(remove);

        using HttpResponseMessage unban = await world.Alice.Client.PostAsync($"/admin/users/{world.Bob.Id}/unban", null, cancellationToken);
        List<JsonElement> carolNearby = await GetNearbyAsync(world.Carol);
        ListPage carolList = await GetListAsync(world.Carol);
        using HttpResponseMessage carolDetail = await world.Carol.Client.GetAsync(SightingUri(world.SightingId), cancellationToken);
        using HttpResponseMessage carolInbox = await world.Carol.Client.GetAsync("/threads", cancellationToken);
        using JsonDocument carolInboxPage = await ReadJsonAsync(carolInbox);
        using HttpResponseMessage carolReply = await world.Carol.Client.PostAsJsonAsync(MessagesUri(world.SightingId, world.ThreadId), new { text = "Still gone?" }, cancellationToken);
        using HttpResponseMessage aliceDetail = await world.Alice.Client.GetAsync(SightingUri(world.SightingId), cancellationToken);
        using JsonDocument aliceSighting = await ReadJsonAsync(aliceDetail);

        Assert.Equal(HttpStatusCode.OK, remove.StatusCode);
        Assert.True(removed.RootElement.GetProperty("isReporterBanned").GetBoolean());
        Assert.Equal(HttpStatusCode.OK, unban.StatusCode);
        Assert.Equal([world.CarolSightingId], carolNearby.Select(item => item.GetProperty("id").GetGuid()));
        Assert.Equal([world.CarolSightingId], carolList.Items.Select(item => item.GetProperty("id").GetGuid()));
        Assert.Equal(1, carolList.TotalCount);
        Assert.Equal(HttpStatusCode.NotFound, carolDetail.StatusCode);
        Assert.True(Assert.Single(carolInboxPage.RootElement.GetProperty("items").EnumerateArray()).GetProperty("isSightingRemoved").GetBoolean());
        await AssertSightingRemovedAsync(world.Carol, carolReply);
        Assert.Equal(HttpStatusCode.OK, aliceDetail.StatusCode);
        Assert.Equal(removedAt, aliceSighting.RootElement.GetProperty("removedAt").GetDateTimeOffset().UtcDateTime);
        Assert.False(aliceSighting.RootElement.GetProperty("isReporterBanned").GetBoolean());
    }

    public void Dispose()
    {
        foreach (TestUser user in users)
            user.Dispose();

        factory.Dispose();
    }

    private static string SightingUri(Guid sightingId)
    {
        return $"/sightings/{sightingId}";
    }

    private static string CommentsUri(Guid sightingId)
    {
        return $"/sightings/{sightingId}/comments";
    }

    private static string ThreadsUri(Guid sightingId)
    {
        return $"/sightings/{sightingId}/threads";
    }

    private static string MessagesUri(Guid sightingId, Guid threadId)
    {
        return $"/sightings/{sightingId}/threads/{threadId}/messages";
    }

    private static void AssertHiddenByBan(JsonElement sighting)
    {
        Assert.True(sighting.GetProperty("isReporterBanned").GetBoolean());
        Assert.Equal(JsonValueKind.Null, sighting.GetProperty("removedAt").ValueKind);
    }

    private async Task AssertVisibleAgainAsync(World world)
    {
        clock.Advance(TimeSpan.FromMinutes(2));

        List<JsonElement> carolNearby = await GetNearbyAsync(world.Carol);
        ListPage carolList = await GetListAsync(world.Carol);
        using HttpResponseMessage carolDetail = await world.Carol.Client.GetAsync(SightingUri(world.SightingId), cancellationToken);
        using JsonDocument carolSighting = await ReadJsonAsync(carolDetail);
        using HttpResponseMessage carolPhoto = await world.Carol.Client.GetAsync($"{SightingUri(world.SightingId)}/photo", cancellationToken);
        using HttpResponseMessage carolThumbnail = await world.Carol.Client.GetAsync($"{SightingUri(world.SightingId)}/photo/thumbnail", cancellationToken);
        using HttpResponseMessage carolComments = await world.Carol.Client.GetAsync(CommentsUri(world.SightingId), cancellationToken);
        using HttpResponseMessage carolComment = await PostCommentAsync(world.Carol, world.SightingId, "Glad it is back");
        using HttpResponseMessage carolInbox = await world.Carol.Client.GetAsync("/threads", cancellationToken);
        using JsonDocument carolInboxPage = await ReadJsonAsync(carolInbox);
        using HttpResponseMessage carolReply = await world.Carol.Client.PostAsJsonAsync(MessagesUri(world.SightingId, world.ThreadId), new { text = "Back again" }, cancellationToken);
        using HttpResponseMessage aliceDetail = await world.Alice.Client.GetAsync(SightingUri(world.SightingId), cancellationToken);
        using JsonDocument aliceSighting = await ReadJsonAsync(aliceDetail);

        Assert.Equal(new[] { world.SightingId, world.CarolSightingId }.Order(), carolNearby.Select(item => item.GetProperty("id").GetGuid()).Order());
        Assert.All(carolNearby, item => Assert.False(item.GetProperty("isReporterBanned").GetBoolean()));
        Assert.Contains(world.SightingId, carolList.Items.Select(item => item.GetProperty("id").GetGuid()));
        Assert.Equal(2, carolList.TotalCount);
        Assert.Equal(HttpStatusCode.OK, carolDetail.StatusCode);
        Assert.False(carolSighting.RootElement.GetProperty("isReporterBanned").GetBoolean());
        Assert.Equal(JsonValueKind.Null, carolSighting.RootElement.GetProperty("removedAt").ValueKind);
        Assert.Equal(HttpStatusCode.OK, carolPhoto.StatusCode);
        Assert.Equal(HttpStatusCode.OK, carolThumbnail.StatusCode);
        Assert.Equal(HttpStatusCode.OK, carolComments.StatusCode);
        Assert.Equal(HttpStatusCode.Created, carolComment.StatusCode);
        Assert.False(Assert.Single(carolInboxPage.RootElement.GetProperty("items").EnumerateArray()).GetProperty("isSightingRemoved").GetBoolean());
        Assert.Equal(HttpStatusCode.Created, carolReply.StatusCode);
        Assert.Equal(HttpStatusCode.OK, aliceDetail.StatusCode);
        Assert.False(aliceSighting.RootElement.GetProperty("isReporterBanned").GetBoolean());
        Assert.Equal(JsonValueKind.Null, aliceSighting.RootElement.GetProperty("removedAt").ValueKind);
    }

    private async Task AssertSightingRemovedAsync(TestUser user, HttpResponseMessage response)
    {
        string[] codes = await new AccountApiClient(user.Client).ReadErrorCodesAsync(response, cancellationToken);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal([sightingRemoved], codes);
    }

    private async Task<HttpResponseMessage> PostCommentAsync(TestUser user, Guid sightingId, string text)
    {
        HttpResponseMessage response = await user.Client.PostAsJsonAsync(CommentsUri(sightingId), new { text }, cancellationToken);

        return response;
    }

    private async Task<List<JsonElement>> GetNearbyAsync(TestUser user)
    {
        using HttpResponseMessage response = await user.Client.GetAsync(nearbyUri, cancellationToken);
        using JsonDocument document = await ReadJsonAsync(response);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);

        return document.RootElement.GetProperty("items").EnumerateArray().Select(item => item.Clone()).ToList();
    }

    private async Task<ListPage> GetListAsync(TestUser user)
    {
        using HttpResponseMessage response = await user.Client.PostAsJsonAsync(listUri, new { latitude, longitude }, cancellationToken);
        using JsonDocument document = await ReadJsonAsync(response);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);

        List<JsonElement> items = document.RootElement.GetProperty("items").EnumerateArray().Select(item => item.Clone()).ToList();

        return new ListPage(items, document.RootElement.GetProperty("totalCount").GetInt32());
    }

    private async Task<JsonDocument> ReadJsonAsync(HttpResponseMessage response)
    {
        string body = await response.Content.ReadAsStringAsync(cancellationToken);
        JsonDocument document = JsonDocument.Parse(body);

        return document;
    }

    private async Task<World> SeedBannedAsync(DateTimeOffset endsAt)
    {
        TestUser alice = Track(await factory.CreateAdminAsync(aliceEmail, password, aliceDisplayName, cancellationToken));
        TestUser bob = Track(await factory.CreateUserAsync(bobEmail, password, bobDisplayName, cancellationToken));
        TestUser carol = Track(await factory.CreateUserAsync(carolEmail, password, carolDisplayName, cancellationToken));
        Guid sightingId = await bob.CreateSightingAsync(photo: TestPhotos.JpegWithExif(), cancellationToken: cancellationToken);
        Guid carolSightingId = await carol.CreateSightingAsync(cancellationToken: cancellationToken);
        Guid threadId = await carol.StartThreadAsync(sightingId, "I can help catch it", cancellationToken);
        clock.Advance(TimeSpan.FromSeconds(1));
        await bob.ReplyAsync(sightingId, threadId, "Thank you", cancellationToken);
        clock.Advance(TimeSpan.FromSeconds(1));
        using HttpResponseMessage ban = await alice.Client.PostAsJsonAsync($"/admin/users/{bob.Id}/ban", new { endsAt, reason }, cancellationToken);

        Assert.Equal(HttpStatusCode.OK, ban.StatusCode);

        return new World(alice, bob, carol, sightingId, carolSightingId, threadId);
    }

    private TestUser Track(TestUser user)
    {
        users.Add(user);

        return user;
    }

    private sealed record World(
        TestUser Alice,
        TestUser Bob,
        TestUser Carol,
        Guid SightingId,
        Guid CarolSightingId,
        Guid ThreadId);

    private sealed record ListPage(IReadOnlyList<JsonElement> Items, int TotalCount);
}
