using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;

namespace PigeonWatch.IntegrationTests;

public sealed class EndpointFixtureRegistry
{
    public static readonly string[] NotFoundStubKeys =
    [
        "POST auth/register",
        "GET auth/confirmEmail",
        "POST auth/resendConfirmationEmail",
        "POST auth/forgotPassword",
        "POST auth/resetPassword"
    ];

    public static readonly string[] ManageStubKeys =
    [
        "POST auth/manage/2fa",
        "GET auth/manage/info",
        "POST auth/manage/info"
    ];

    private const string validPassword = "Passw0rd!sweep";
    private const string wrongPassword = "Wr0ngPassw0rd!";
    private const string unknownEmail = "nobody.registered@example.org";

    private static readonly string[] malformedBodies = ["", "not json", "{}"];

    public IReadOnlyList<EndpointFixture> Fixtures { get; } =
    [
        new(["POST account/register"], BuildRegister),
        new(["PUT account/profile"], BuildProfile),
        new(["PUT account/password"], BuildPassword),
        new(["GET configuration/client"], BuildConfigurationClient),
        new(["GET configuration/general"], BuildConfigurationGeneral),
        new(["GET resources/{culture}"], BuildResources),
        new(["POST client-errors"], BuildClientErrors),
        new(["POST sightings"], BuildCreateSighting),
        new(["GET sightings/{id:guid}"], BuildGetSighting),
        new(["GET sightings/{id:guid}/photo"], BuildGetSightingPhoto),
        new(["GET sightings/{id:guid}/photo/thumbnail"], BuildGetSightingPhotoThumbnail),
        new(["GET sightings/nearby"], BuildNearby),
        new(["POST sightings/list"], BuildList),
        new(["GET sightings/mine"], BuildMine),
        new(["PUT sightings/{id:guid}"], BuildUpdateSighting),
        new(["DELETE sightings/{id:guid}"], BuildRemoveSighting),
        new(["POST sightings/{id:guid}/restore"], BuildRestoreSighting),
        new(["GET sightings/{sightingId:guid}/comments"], BuildListComments),
        new(["POST sightings/{sightingId:guid}/comments"], BuildCreateComment),
        new(["PUT sightings/{sightingId:guid}/comments/{commentId:guid}"], BuildUpdateComment),
        new(["DELETE sightings/{sightingId:guid}/comments/{commentId:guid}"], BuildDeleteComment),
        new(["GET sightings/{sightingId:guid}/threads"], BuildListSightingThreads),
        new(["POST sightings/{sightingId:guid}/threads"], BuildStartThread),
        new(["GET sightings/{sightingId:guid}/threads/{threadId:guid}/messages"], BuildListMessages),
        new(["POST sightings/{sightingId:guid}/threads/{threadId:guid}/messages"], BuildReply),
        new(["PUT sightings/{sightingId:guid}/threads/{threadId:guid}/read"], BuildMarkThreadRead),
        new(["GET threads"], BuildListThreads),
        new(["GET threads/unread-count"], BuildUnreadMessageCount),
        new(["GET admin/users"], BuildSearchUsers),
        new(["GET admin/users/{userId:guid}"], BuildGetUser),
        new(["GET admin/threads"], BuildListAdminThreads),
        new(["POST admin/users/{userId:guid}/ban"], BuildBanUser),
        new(["POST admin/users/{userId:guid}/unban"], BuildUnbanUser),
        new(["GET admin/users/{userId:guid}/messages"], BuildAdminListMessages),
        new(["POST admin/users/{userId:guid}/messages"], BuildAdminPostMessage),
        new(["PUT admin/users/{userId:guid}/read"], BuildAdminMarkRead),
        new(["GET admin-thread"], BuildGetAdminThread),
        new(["GET admin-thread/messages"], BuildListAdminThreadMessages),
        new(["POST admin-thread/messages"], BuildReplyInAdminThread),
        new(["PUT admin-thread/read"], BuildMarkAdminThreadRead),
        new(["POST admin-thread/messages/{messageId:guid}/acknowledge"], BuildAcknowledgeWarning),
        new(["POST auth/login"], BuildLogin),
        new(["POST auth/refresh"], BuildRefresh),
        new([.. NotFoundStubKeys, .. ManageStubKeys], BuildStubs)
    ];

    public IReadOnlyList<EndpointExemption> Exemptions { get; } = [];

    public HashSet<string> CoveredKeys()
    {
        HashSet<string> keys = [];

        foreach (EndpointFixture fixture in Fixtures)
            keys.UnionWith(fixture.Keys);

        foreach (EndpointExemption exemption in Exemptions)
            keys.Add(exemption.Key);

        return keys;
    }

    public IReadOnlyList<FixtureRequest> BuildRequests(string key, FixtureContext context)
    {
        EndpointFixture? fixture = Fixtures.FirstOrDefault(candidate => candidate.Keys.Contains(key));

        if (fixture is null)
            throw new InvalidOperationException($"No fixture covers {key}.");

        List<FixtureRequest> requests = fixture.Build(context).Where(request => request.Key == key).ToList();

        return requests;
    }

    private static IReadOnlyList<FixtureRequest> BuildRegister(FixtureContext context)
    {
        const string key = "POST account/register";
        const string uri = "/account/register";
        string suffix = NewSuffix();
        List<FixtureRequest> requests =
        [
            Make(key, "fresh account", JsonOf(HttpMethod.Post, uri, new { email = $"sweep.{suffix}@example.org", password = validPassword, displayName = $"Sweep{suffix}" })),
            Make(key, "invalid email", JsonOf(HttpMethod.Post, uri, new { email = "not-an-email", password = validPassword, displayName = $"Sweep{suffix}Bad" })),
            Make(key, "taken display name with a fresh email", JsonOf(HttpMethod.Post, uri, new { email = $"sweep.taken.{suffix}@example.org", password = validPassword, displayName = context.RegisteredDisplayNames[0] }))
        ];

        for (int index = 0; index < context.RegisteredEmails.Count; index++)
        {
            string email = context.RegisteredEmails[index];

            requests.Add(Make(key, $"registered email {index}", JsonOf(HttpMethod.Post, uri, new { email, password = validPassword, displayName = $"Sweep{suffix}{index}" })));
            requests.Add(Make(key, $"registered email {index} upper-cased and padded", JsonOf(HttpMethod.Post, uri, new { email = $" {email.ToUpperInvariant()} ", password = validPassword, displayName = $"Sweep{suffix}{index}x" })));
        }

        AddMalformed(requests, key, HttpMethod.Post, uri);

        return requests;
    }

    private static IReadOnlyList<FixtureRequest> BuildProfile(FixtureContext context)
    {
        const string key = "PUT account/profile";
        const string uri = "/account/profile";
        string suffix = NewSuffix();
        List<FixtureRequest> requests =
        [
            Make(key, "unique new name", JsonOf(HttpMethod.Put, uri, new { displayName = $"Renamed{suffix}" })),
            Make(key, "taken display name", JsonOf(HttpMethod.Put, uri, new { displayName = context.RegisteredDisplayNames[0] }))
        ];

        for (int index = 0; index < context.RegisteredEmails.Count; index++)
            requests.Add(Make(key, $"display name holding registered email {index}", JsonOf(HttpMethod.Put, uri, new { displayName = context.RegisteredEmails[index] })));

        AddMalformed(requests, key, HttpMethod.Put, uri);

        return requests;
    }

    private static IReadOnlyList<FixtureRequest> BuildPassword(FixtureContext context)
    {
        const string key = "PUT account/password";
        const string uri = "/account/password";
        List<FixtureRequest> requests =
        [
            Make(key, "wrong current password", JsonOf(HttpMethod.Put, uri, new { currentPassword = wrongPassword, newPassword = validPassword })),
            Make(key, "weak new password", JsonOf(HttpMethod.Put, uri, new { currentPassword = wrongPassword, newPassword = "short" }))
        ];

        AddMalformed(requests, key, HttpMethod.Put, uri);

        return requests;
    }

    private static IReadOnlyList<FixtureRequest> BuildConfigurationClient(FixtureContext context)
    {
        return [Make("GET configuration/client", "client configuration", new HttpRequestMessage(HttpMethod.Get, "/configuration/client"))];
    }

    private static IReadOnlyList<FixtureRequest> BuildConfigurationGeneral(FixtureContext context)
    {
        return [Make("GET configuration/general", "general configuration", new HttpRequestMessage(HttpMethod.Get, "/configuration/general"))];
    }

    private static IReadOnlyList<FixtureRequest> BuildResources(FixtureContext context)
    {
        const string key = "GET resources/{culture}";

        return
        [
            Make(key, "english", new HttpRequestMessage(HttpMethod.Get, "/resources/en")),
            Make(key, "unknown culture", new HttpRequestMessage(HttpMethod.Get, "/resources/xx"))
        ];
    }

    private static IReadOnlyList<FixtureRequest> BuildCreateSighting(FixtureContext context)
    {
        const string key = "POST sightings";
        const string uri = "/sightings";
        List<FixtureRequest> requests =
        [
            Make(key, "valid sighting", SightingForm.Request(SightingFields(1, 2, 52.2297))),
            Make(key, "valid sighting with a photo", SightingForm.Request(SightingFields(1, 2, 52.2297), TestPhotos.JpegWithExif())),
            Make(key, "photo of an unsupported type", SightingForm.Request(SightingFields(1, 2, 52.2297), TestPhotos.Gif, "image/gif")),
            Make(key, "invalid initial status", SightingForm.Request(SightingFields(99, 2, 52.2297))),
            Make(key, "invalid criticality", SightingForm.Request(SightingFields(1, 99, 52.2297))),
            Make(key, "out of range location", SightingForm.Request(SightingFields(1, 2, 200)))
        ];

        AddMalformedMultipart(requests, key, HttpMethod.Post, uri);

        return requests;
    }

    private static IReadOnlyList<FixtureRequest> BuildClientErrors(FixtureContext context)
    {
        const string key = "POST client-errors";
        const string uri = "/client-errors";
        List<FixtureRequest> requests =
        [
            Make(key, "valid report", JsonOf(HttpMethod.Post, uri, new { kind = "api-failure", context = "nearby.load", httpStatus = 500, errorName = "HttpErrorResponse", traceId = "4bf92f3577b34da6", route = "/sightings/:id", sessionId = Guid.NewGuid() })),
            Make(key, "unknown kind", JsonOf(HttpMethod.Post, uri, new { kind = "other", context = "nearby.load", route = "/", sessionId = Guid.NewGuid() })),
            Make(key, "context holding a registered email", JsonOf(HttpMethod.Post, uri, new { kind = "fallback", context = context.RegisteredEmails[0], route = "/", sessionId = Guid.NewGuid() }))
        ];

        AddMalformed(requests, key, HttpMethod.Post, uri);

        return requests;
    }

    private static IReadOnlyList<FixtureRequest> BuildGetSighting(FixtureContext context)
    {
        const string key = "GET sightings/{id:guid}";

        return
        [
            Make(key, "existing sighting", new HttpRequestMessage(HttpMethod.Get, $"/sightings/{context.SightingId}")),
            Make(key, "unknown sighting", new HttpRequestMessage(HttpMethod.Get, $"/sightings/{Guid.NewGuid()}"))
        ];
    }

    private static IReadOnlyList<FixtureRequest> BuildGetSightingPhoto(FixtureContext context)
    {
        const string key = "GET sightings/{id:guid}/photo";

        return
        [
            Make(key, "existing sighting with a photo", new HttpRequestMessage(HttpMethod.Get, $"/sightings/{context.SightingId}/photo")),
            Make(key, "unknown sighting", new HttpRequestMessage(HttpMethod.Get, $"/sightings/{Guid.NewGuid()}/photo"))
        ];
    }

    private static IReadOnlyList<FixtureRequest> BuildGetSightingPhotoThumbnail(FixtureContext context)
    {
        const string key = "GET sightings/{id:guid}/photo/thumbnail";

        return
        [
            Make(key, "existing sighting with a photo", new HttpRequestMessage(HttpMethod.Get, $"/sightings/{context.SightingId}/photo/thumbnail")),
            Make(key, "unknown sighting", new HttpRequestMessage(HttpMethod.Get, $"/sightings/{Guid.NewGuid()}/photo/thumbnail"))
        ];
    }

    private static IReadOnlyList<FixtureRequest> BuildNearby(FixtureContext context)
    {
        const string key = "GET sightings/nearby";

        return
        [
            Make(key, "in range", new HttpRequestMessage(HttpMethod.Get, "/sightings/nearby?latitude=52.2297&longitude=21.0122")),
            Make(key, "latitude out of range", new HttpRequestMessage(HttpMethod.Get, "/sightings/nearby?latitude=999&longitude=21.0122")),
            Make(key, "missing coordinates", new HttpRequestMessage(HttpMethod.Get, "/sightings/nearby")),
            Make(key, "non numeric coordinates", new HttpRequestMessage(HttpMethod.Get, "/sightings/nearby?latitude=abc&longitude=def")),
            Make(key, "valid status and criticality filter", new HttpRequestMessage(HttpMethod.Get, "/sightings/nearby?latitude=52.2297&longitude=21.0122&statuses=1&statuses=2&criticalities=3")),
            Make(key, "resolved status and undefined criticality filter", new HttpRequestMessage(HttpMethod.Get, "/sightings/nearby?latitude=52.2297&longitude=21.0122&statuses=6&criticalities=9")),
            Make(key, "non numeric filter value", new HttpRequestMessage(HttpMethod.Get, "/sightings/nearby?latitude=52.2297&longitude=21.0122&statuses=abc"))
        ];
    }

    private static IReadOnlyList<FixtureRequest> BuildList(FixtureContext context)
    {
        const string key = "POST sightings/list";
        const string uri = "/sightings/list";
        List<FixtureRequest> requests =
        [
            Make(key, "default body", JsonOf(HttpMethod.Post, uri, new { latitude = 52.2297, longitude = 21.0122 })),
            Make(key, "page 2 with size 20", JsonOf(HttpMethod.Post, uri, new { latitude = 52.2297, longitude = 21.0122, page = 2, pageSize = 20 })),
            Make(key, "resolved status filter", JsonOf(HttpMethod.Post, uri, new { latitude = 52.2297, longitude = 21.0122, statuses = new[] { 6 } })),
            Make(key, "page 0", JsonOf(HttpMethod.Post, uri, new { latitude = 52.2297, longitude = 21.0122, page = 0 })),
            Make(key, "page int.MaxValue", JsonOf(HttpMethod.Post, uri, new { latitude = 52.2297, longitude = 21.0122, page = int.MaxValue })),
            Make(key, "page size 15", JsonOf(HttpMethod.Post, uri, new { latitude = 52.2297, longitude = 21.0122, pageSize = 15 })),
            Make(key, "latitude out of range", JsonOf(HttpMethod.Post, uri, new { latitude = 999, longitude = 21.0122 })),
            Make(key, "missing coordinates", JsonOf(HttpMethod.Post, uri, new { page = 1 })),
            Make(key, "non numeric status", JsonOf(HttpMethod.Post, uri, new { latitude = 52.2297, longitude = 21.0122, statuses = new[] { "abc" } }))
        ];

        AddMalformed(requests, key, HttpMethod.Post, uri);

        return requests;
    }

    private static IReadOnlyList<FixtureRequest> BuildMine(FixtureContext context)
    {
        return [Make("GET sightings/mine", "own sightings", new HttpRequestMessage(HttpMethod.Get, "/sightings/mine"))];
    }

    private static IReadOnlyList<FixtureRequest> BuildUpdateSighting(FixtureContext context)
    {
        const string key = "PUT sightings/{id:guid}";
        string uri = $"/sightings/{context.SightingId}";
        Dictionary<string, string> forgedLocation = UpdateFields(1, 2);
        forgedLocation["latitude"] = "10.5";
        forgedLocation["longitude"] = "-20.25";
        List<FixtureRequest> requests =
        [
            Make(key, "unchanged description of the engaged sighting", SightingForm.UpdateRequest(context.SightingId, UpdateFields(1, 2))),
            Make(key, "unchanged description with a new photo", SightingForm.UpdateRequest(context.SightingId, UpdateFields(1, 3), TestPhotos.JpegWithExif())),
            Make(key, "forged location parts", SightingForm.UpdateRequest(context.SightingId, forgedLocation)),
            Make(key, "photo of an unsupported type", SightingForm.UpdateRequest(context.SightingId, UpdateFields(1, 2), TestPhotos.Gif, "image/gif")),
            Make(key, "photo together with remove photo", SightingForm.UpdateRequest(context.SightingId, UpdateFields(1, 2, removePhoto: true), TestPhotos.JpegWithExif())),
            Make(key, "changed description of the engaged sighting", SightingForm.UpdateRequest(context.SightingId, UpdateFields(1, 2, "Sweep changed description."))),
            Make(key, "invalid status transition", SightingForm.UpdateRequest(context.SightingId, UpdateFields(3, 2))),
            Make(key, "undefined status", SightingForm.UpdateRequest(context.SightingId, UpdateFields(99, 2))),
            Make(key, "undefined criticality", SightingForm.UpdateRequest(context.SightingId, UpdateFields(1, 99))),
            Make(key, "unknown sighting", SightingForm.UpdateRequest(Guid.NewGuid(), UpdateFields(1, 2)))
        ];

        AddMalformedMultipart(requests, key, HttpMethod.Put, uri);

        return requests;
    }

    private static IReadOnlyList<FixtureRequest> BuildRemoveSighting(FixtureContext context)
    {
        const string key = "DELETE sightings/{id:guid}";

        return
        [
            Make(key, "seeded sighting", new HttpRequestMessage(HttpMethod.Delete, $"/sightings/{context.SightingId}")),
            Make(key, "unknown sighting", new HttpRequestMessage(HttpMethod.Delete, $"/sightings/{Guid.NewGuid()}"))
        ];
    }

    private static IReadOnlyList<FixtureRequest> BuildRestoreSighting(FixtureContext context)
    {
        const string key = "POST sightings/{id:guid}/restore";

        return
        [
            Make(key, "seeded sighting", new HttpRequestMessage(HttpMethod.Post, $"/sightings/{context.SightingId}/restore")),
            Make(key, "unknown sighting", new HttpRequestMessage(HttpMethod.Post, $"/sightings/{Guid.NewGuid()}/restore"))
        ];
    }

    private static IReadOnlyList<FixtureRequest> BuildListComments(FixtureContext context)
    {
        const string key = "GET sightings/{sightingId:guid}/comments";

        return
        [
            Make(key, "first page", new HttpRequestMessage(HttpMethod.Get, $"/sightings/{context.SightingId}/comments")),
            Make(key, "page 2", new HttpRequestMessage(HttpMethod.Get, $"/sightings/{context.SightingId}/comments?page=2")),
            Make(key, "page 0", new HttpRequestMessage(HttpMethod.Get, $"/sightings/{context.SightingId}/comments?page=0")),
            Make(key, "non numeric page", new HttpRequestMessage(HttpMethod.Get, $"/sightings/{context.SightingId}/comments?page=abc")),
            Make(key, "unknown sighting", new HttpRequestMessage(HttpMethod.Get, $"/sightings/{Guid.NewGuid()}/comments"))
        ];
    }

    private static IReadOnlyList<FixtureRequest> BuildCreateComment(FixtureContext context)
    {
        const string key = "POST sightings/{sightingId:guid}/comments";
        string uri = $"/sightings/{context.SightingId}/comments";
        List<FixtureRequest> requests =
        [
            Make(key, "valid comment", JsonOf(HttpMethod.Post, uri, new { text = "Sweep comment" })),
            Make(key, "second valid comment", JsonOf(HttpMethod.Post, uri, new { text = "Another sweep comment" })),
            Make(key, "whitespace only text", JsonOf(HttpMethod.Post, uri, new { text = "   " })),
            Make(key, "text over the limit", JsonOf(HttpMethod.Post, uri, new { text = new string('x', 501) })),
            Make(key, "unknown sighting", JsonOf(HttpMethod.Post, $"/sightings/{Guid.NewGuid()}/comments", new { text = "Sweep comment" }))
        ];

        AddMalformed(requests, key, HttpMethod.Post, uri);

        return requests;
    }

    private static IReadOnlyList<FixtureRequest> BuildUpdateComment(FixtureContext context)
    {
        const string key = "PUT sightings/{sightingId:guid}/comments/{commentId:guid}";
        string uri = $"/sightings/{context.SightingId}/comments/{context.CommentId}";
        List<FixtureRequest> requests =
        [
            Make(key, "seeded comment", JsonOf(HttpMethod.Put, uri, new { text = "Edited sweep comment" })),
            Make(key, "whitespace only text", JsonOf(HttpMethod.Put, uri, new { text = "   " })),
            Make(key, "unknown comment", JsonOf(HttpMethod.Put, $"/sightings/{context.SightingId}/comments/{Guid.NewGuid()}", new { text = "Edited sweep comment" })),
            Make(key, "seeded comment under an unknown sighting", JsonOf(HttpMethod.Put, $"/sightings/{Guid.NewGuid()}/comments/{context.CommentId}", new { text = "Edited sweep comment" }))
        ];

        AddMalformed(requests, key, HttpMethod.Put, uri);

        return requests;
    }

    private static IReadOnlyList<FixtureRequest> BuildDeleteComment(FixtureContext context)
    {
        const string key = "DELETE sightings/{sightingId:guid}/comments/{commentId:guid}";

        return
        [
            Make(key, "unknown comment", new HttpRequestMessage(HttpMethod.Delete, $"/sightings/{context.SightingId}/comments/{Guid.NewGuid()}")),
            Make(key, "seeded comment", new HttpRequestMessage(HttpMethod.Delete, $"/sightings/{context.SightingId}/comments/{context.CommentId}")),
            Make(key, "seeded comment again", new HttpRequestMessage(HttpMethod.Delete, $"/sightings/{context.SightingId}/comments/{context.CommentId}"))
        ];
    }

    private static IReadOnlyList<FixtureRequest> BuildListSightingThreads(FixtureContext context)
    {
        const string key = "GET sightings/{sightingId:guid}/threads";

        return
        [
            Make(key, "first page", new HttpRequestMessage(HttpMethod.Get, $"/sightings/{context.SightingId}/threads")),
            Make(key, "page 2", new HttpRequestMessage(HttpMethod.Get, $"/sightings/{context.SightingId}/threads?page=2")),
            Make(key, "page 0", new HttpRequestMessage(HttpMethod.Get, $"/sightings/{context.SightingId}/threads?page=0")),
            Make(key, "page int.MaxValue", new HttpRequestMessage(HttpMethod.Get, $"/sightings/{context.SightingId}/threads?page={int.MaxValue}")),
            Make(key, "non numeric page", new HttpRequestMessage(HttpMethod.Get, $"/sightings/{context.SightingId}/threads?page=abc")),
            Make(key, "unknown sighting", new HttpRequestMessage(HttpMethod.Get, $"/sightings/{Guid.NewGuid()}/threads"))
        ];
    }

    private static IReadOnlyList<FixtureRequest> BuildStartThread(FixtureContext context)
    {
        const string key = "POST sightings/{sightingId:guid}/threads";
        string uri = $"/sightings/{context.SightingId}/threads";
        List<FixtureRequest> requests =
        [
            Make(key, "valid message", JsonOf(HttpMethod.Post, uri, new { text = "Sweep message" })),
            Make(key, "second valid message", JsonOf(HttpMethod.Post, uri, new { text = "Another sweep message" })),
            Make(key, "whitespace only text", JsonOf(HttpMethod.Post, uri, new { text = "   " })),
            Make(key, "text over the limit", JsonOf(HttpMethod.Post, uri, new { text = new string('x', 1001) })),
            Make(key, "unknown sighting", JsonOf(HttpMethod.Post, $"/sightings/{Guid.NewGuid()}/threads", new { text = "Sweep message" }))
        ];

        AddMalformed(requests, key, HttpMethod.Post, uri);

        return requests;
    }

    private static IReadOnlyList<FixtureRequest> BuildListMessages(FixtureContext context)
    {
        const string key = "GET sightings/{sightingId:guid}/threads/{threadId:guid}/messages";
        string uri = $"/sightings/{context.SightingId}/threads/{context.ThreadId}/messages";

        return
        [
            Make(key, "first page", new HttpRequestMessage(HttpMethod.Get, uri)),
            Make(key, "page 2", new HttpRequestMessage(HttpMethod.Get, $"{uri}?page=2")),
            Make(key, "page 0", new HttpRequestMessage(HttpMethod.Get, $"{uri}?page=0")),
            Make(key, "page int.MaxValue", new HttpRequestMessage(HttpMethod.Get, $"{uri}?page={int.MaxValue}")),
            Make(key, "non numeric page", new HttpRequestMessage(HttpMethod.Get, $"{uri}?page=abc")),
            Make(key, "unknown thread", new HttpRequestMessage(HttpMethod.Get, $"/sightings/{context.SightingId}/threads/{Guid.NewGuid()}/messages")),
            Make(key, "seeded thread under an unknown sighting", new HttpRequestMessage(HttpMethod.Get, $"/sightings/{Guid.NewGuid()}/threads/{context.ThreadId}/messages"))
        ];
    }

    private static IReadOnlyList<FixtureRequest> BuildReply(FixtureContext context)
    {
        const string key = "POST sightings/{sightingId:guid}/threads/{threadId:guid}/messages";
        string uri = $"/sightings/{context.SightingId}/threads/{context.ThreadId}/messages";
        List<FixtureRequest> requests =
        [
            Make(key, "valid reply", JsonOf(HttpMethod.Post, uri, new { text = "Sweep reply" })),
            Make(key, "second valid reply", JsonOf(HttpMethod.Post, uri, new { text = "Another sweep reply" })),
            Make(key, "whitespace only text", JsonOf(HttpMethod.Post, uri, new { text = "   " })),
            Make(key, "text over the limit", JsonOf(HttpMethod.Post, uri, new { text = new string('x', 1001) })),
            Make(key, "unknown thread", JsonOf(HttpMethod.Post, $"/sightings/{context.SightingId}/threads/{Guid.NewGuid()}/messages", new { text = "Sweep reply" })),
            Make(key, "seeded thread under an unknown sighting", JsonOf(HttpMethod.Post, $"/sightings/{Guid.NewGuid()}/threads/{context.ThreadId}/messages", new { text = "Sweep reply" }))
        ];

        AddMalformed(requests, key, HttpMethod.Post, uri);

        return requests;
    }

    private static IReadOnlyList<FixtureRequest> BuildMarkThreadRead(FixtureContext context)
    {
        const string key = "PUT sightings/{sightingId:guid}/threads/{threadId:guid}/read";
        string uri = $"/sightings/{context.SightingId}/threads/{context.ThreadId}/read";
        object body = new { seenAt = DateTimeOffset.UtcNow };
        List<FixtureRequest> requests =
        [
            Make(key, "seeded thread", JsonOf(HttpMethod.Put, uri, body)),
            Make(key, "seeded thread again", JsonOf(HttpMethod.Put, uri, body)),
            Make(key, "missing seen time", JsonOf(HttpMethod.Put, uri, new { })),
            Make(key, "unknown thread", JsonOf(HttpMethod.Put, $"/sightings/{context.SightingId}/threads/{Guid.NewGuid()}/read", body)),
            Make(key, "seeded thread under an unknown sighting", JsonOf(HttpMethod.Put, $"/sightings/{Guid.NewGuid()}/threads/{context.ThreadId}/read", body))
        ];

        AddMalformed(requests, key, HttpMethod.Put, uri);

        return requests;
    }

    private static IReadOnlyList<FixtureRequest> BuildUnreadMessageCount(FixtureContext context)
    {
        return [Make("GET threads/unread-count", "unread message count", new HttpRequestMessage(HttpMethod.Get, "/threads/unread-count"))];
    }

    private static IReadOnlyList<FixtureRequest> BuildListThreads(FixtureContext context)
    {
        const string key = "GET threads";

        return
        [
            Make(key, "first page", new HttpRequestMessage(HttpMethod.Get, "/threads")),
            Make(key, "page 2", new HttpRequestMessage(HttpMethod.Get, "/threads?page=2")),
            Make(key, "page 0", new HttpRequestMessage(HttpMethod.Get, "/threads?page=0")),
            Make(key, "page int.MaxValue", new HttpRequestMessage(HttpMethod.Get, $"/threads?page={int.MaxValue}")),
            Make(key, "non numeric page", new HttpRequestMessage(HttpMethod.Get, "/threads?page=abc"))
        ];
    }

    private static IReadOnlyList<FixtureRequest> BuildSearchUsers(FixtureContext context)
    {
        const string key = "GET admin/users";
        string partialName = context.RegisteredDisplayNames[1][..3];

        return
        [
            Make(key, "no query", new HttpRequestMessage(HttpMethod.Get, "/admin/users")),
            Make(key, "registered display name", new HttpRequestMessage(HttpMethod.Get, $"/admin/users?query={Uri.EscapeDataString(context.RegisteredDisplayNames[1])}&page=1")),
            Make(key, "lower-cased part of a display name", new HttpRequestMessage(HttpMethod.Get, $"/admin/users?query={Uri.EscapeDataString(partialName.ToLowerInvariant())}")),
            Make(key, "registered email", new HttpRequestMessage(HttpMethod.Get, $"/admin/users?query={Uri.EscapeDataString(context.RegisteredEmails[0])}")),
            Make(key, "page 2", new HttpRequestMessage(HttpMethod.Get, "/admin/users?page=2")),
            Make(key, "page 0", new HttpRequestMessage(HttpMethod.Get, "/admin/users?page=0")),
            Make(key, "page int.MaxValue", new HttpRequestMessage(HttpMethod.Get, $"/admin/users?page={int.MaxValue}")),
            Make(key, "non numeric page", new HttpRequestMessage(HttpMethod.Get, "/admin/users?page=abc")),
            Make(key, "page size 30", new HttpRequestMessage(HttpMethod.Get, "/admin/users?page=1&pageSize=30")),
            Make(key, "page size 15", new HttpRequestMessage(HttpMethod.Get, "/admin/users?page=1&pageSize=15")),
            Make(key, "non numeric page size", new HttpRequestMessage(HttpMethod.Get, "/admin/users?pageSize=abc"))
        ];
    }

    private static IReadOnlyList<FixtureRequest> BuildGetUser(FixtureContext context)
    {
        const string key = "GET admin/users/{userId:guid}";

        return
        [
            Make(key, "seeded user", new HttpRequestMessage(HttpMethod.Get, $"/admin/users/{context.UserId}")),
            Make(key, "unknown user", new HttpRequestMessage(HttpMethod.Get, $"/admin/users/{Guid.NewGuid()}"))
        ];
    }

    private static IReadOnlyList<FixtureRequest> BuildListAdminThreads(FixtureContext context)
    {
        const string key = "GET admin/threads";

        return
        [
            Make(key, "first page", new HttpRequestMessage(HttpMethod.Get, "/admin/threads")),
            Make(key, "page 2", new HttpRequestMessage(HttpMethod.Get, "/admin/threads?page=2")),
            Make(key, "page 0", new HttpRequestMessage(HttpMethod.Get, "/admin/threads?page=0")),
            Make(key, "page int.MaxValue", new HttpRequestMessage(HttpMethod.Get, $"/admin/threads?page={int.MaxValue}")),
            Make(key, "non numeric page", new HttpRequestMessage(HttpMethod.Get, "/admin/threads?page=abc"))
        ];
    }

    private static IReadOnlyList<FixtureRequest> BuildBanUser(FixtureContext context)
    {
        const string key = "POST admin/users/{userId:guid}/ban";
        string uri = $"/admin/users/{context.UserId}/ban";
        List<FixtureRequest> requests =
        [
            Make(key, "seeded user with an end", JsonOf(HttpMethod.Post, uri, new { endsAt = DateTimeOffset.UtcNow.AddDays(7), reason = "Sweep ban" })),
            Make(key, "seeded user permanently", JsonOf(HttpMethod.Post, uri, new { reason = "Sweep ban" })),
            Make(key, "whitespace only reason", JsonOf(HttpMethod.Post, uri, new { reason = "   " })),
            Make(key, "reason over the limit", JsonOf(HttpMethod.Post, uri, new { reason = new string('x', 501) })),
            Make(key, "end in the past", JsonOf(HttpMethod.Post, uri, new { endsAt = DateTimeOffset.UtcNow.AddDays(-1), reason = "Sweep ban" })),
            Make(key, "unknown user", JsonOf(HttpMethod.Post, $"/admin/users/{Guid.NewGuid()}/ban", new { reason = "Sweep ban" }))
        ];

        AddMalformed(requests, key, HttpMethod.Post, uri);

        return requests;
    }

    private static IReadOnlyList<FixtureRequest> BuildUnbanUser(FixtureContext context)
    {
        const string key = "POST admin/users/{userId:guid}/unban";

        return
        [
            Make(key, "seeded user", new HttpRequestMessage(HttpMethod.Post, $"/admin/users/{context.UserId}/unban")),
            Make(key, "unknown user", new HttpRequestMessage(HttpMethod.Post, $"/admin/users/{Guid.NewGuid()}/unban"))
        ];
    }

    private static IReadOnlyList<FixtureRequest> BuildAdminListMessages(FixtureContext context)
    {
        const string key = "GET admin/users/{userId:guid}/messages";
        string uri = $"/admin/users/{context.UserId}/messages";

        return
        [
            Make(key, "first page", new HttpRequestMessage(HttpMethod.Get, uri)),
            Make(key, "page 2", new HttpRequestMessage(HttpMethod.Get, $"{uri}?page=2")),
            Make(key, "page 0", new HttpRequestMessage(HttpMethod.Get, $"{uri}?page=0")),
            Make(key, "page int.MaxValue", new HttpRequestMessage(HttpMethod.Get, $"{uri}?page={int.MaxValue}")),
            Make(key, "non numeric page", new HttpRequestMessage(HttpMethod.Get, $"{uri}?page=abc")),
            Make(key, "unknown user", new HttpRequestMessage(HttpMethod.Get, $"/admin/users/{Guid.NewGuid()}/messages"))
        ];
    }

    private static IReadOnlyList<FixtureRequest> BuildAdminPostMessage(FixtureContext context)
    {
        const string key = "POST admin/users/{userId:guid}/messages";
        string uri = $"/admin/users/{context.UserId}/messages";
        List<FixtureRequest> requests =
        [
            Make(key, "plain message to the seeded user", JsonOf(HttpMethod.Post, uri, new { text = "Sweep admin message" })),
            Make(key, "warning to the seeded user", JsonOf(HttpMethod.Post, uri, new { text = "Sweep admin warning", isWarning = true })),
            Make(key, "whitespace only text", JsonOf(HttpMethod.Post, uri, new { text = "   " })),
            Make(key, "text over the limit", JsonOf(HttpMethod.Post, uri, new { text = new string('x', 1001) })),
            Make(key, "unknown user", JsonOf(HttpMethod.Post, $"/admin/users/{Guid.NewGuid()}/messages", new { text = "Sweep admin message" }))
        ];

        AddMalformed(requests, key, HttpMethod.Post, uri);

        return requests;
    }

    private static IReadOnlyList<FixtureRequest> BuildAdminMarkRead(FixtureContext context)
    {
        const string key = "PUT admin/users/{userId:guid}/read";
        string uri = $"/admin/users/{context.UserId}/read";
        object body = new { seenAt = DateTimeOffset.UtcNow };
        List<FixtureRequest> requests =
        [
            Make(key, "seeded user", JsonOf(HttpMethod.Put, uri, body)),
            Make(key, "missing seen time", JsonOf(HttpMethod.Put, uri, new { })),
            Make(key, "unknown user", JsonOf(HttpMethod.Put, $"/admin/users/{Guid.NewGuid()}/read", body))
        ];

        AddMalformed(requests, key, HttpMethod.Put, uri);

        return requests;
    }

    private static IReadOnlyList<FixtureRequest> BuildGetAdminThread(FixtureContext context)
    {
        return [Make("GET admin-thread", "own admin conversation", new HttpRequestMessage(HttpMethod.Get, "/admin-thread"))];
    }

    private static IReadOnlyList<FixtureRequest> BuildListAdminThreadMessages(FixtureContext context)
    {
        const string key = "GET admin-thread/messages";

        return
        [
            Make(key, "first page", new HttpRequestMessage(HttpMethod.Get, "/admin-thread/messages")),
            Make(key, "page 2", new HttpRequestMessage(HttpMethod.Get, "/admin-thread/messages?page=2")),
            Make(key, "page 0", new HttpRequestMessage(HttpMethod.Get, "/admin-thread/messages?page=0")),
            Make(key, "page int.MaxValue", new HttpRequestMessage(HttpMethod.Get, $"/admin-thread/messages?page={int.MaxValue}")),
            Make(key, "non numeric page", new HttpRequestMessage(HttpMethod.Get, "/admin-thread/messages?page=abc"))
        ];
    }

    private static IReadOnlyList<FixtureRequest> BuildReplyInAdminThread(FixtureContext context)
    {
        const string key = "POST admin-thread/messages";
        const string uri = "/admin-thread/messages";
        List<FixtureRequest> requests =
        [
            Make(key, "valid reply", JsonOf(HttpMethod.Post, uri, new { text = "Sweep admin reply" })),
            Make(key, "reply with a forged warning flag", JsonOf(HttpMethod.Post, uri, new { text = "Sweep forged warning", isWarning = true })),
            Make(key, "whitespace only text", JsonOf(HttpMethod.Post, uri, new { text = "   " })),
            Make(key, "text over the limit", JsonOf(HttpMethod.Post, uri, new { text = new string('x', 1001) }))
        ];

        AddMalformed(requests, key, HttpMethod.Post, uri);

        return requests;
    }

    private static IReadOnlyList<FixtureRequest> BuildMarkAdminThreadRead(FixtureContext context)
    {
        const string key = "PUT admin-thread/read";
        const string uri = "/admin-thread/read";
        object body = new { seenAt = DateTimeOffset.UtcNow };
        List<FixtureRequest> requests =
        [
            Make(key, "own admin conversation", JsonOf(HttpMethod.Put, uri, body)),
            Make(key, "own admin conversation again", JsonOf(HttpMethod.Put, uri, body)),
            Make(key, "missing seen time", JsonOf(HttpMethod.Put, uri, new { }))
        ];

        AddMalformed(requests, key, HttpMethod.Put, uri);

        return requests;
    }

    private static IReadOnlyList<FixtureRequest> BuildAcknowledgeWarning(FixtureContext context)
    {
        const string key = "POST admin-thread/messages/{messageId:guid}/acknowledge";

        return
        [
            Make(key, "seeded warning", new HttpRequestMessage(HttpMethod.Post, $"/admin-thread/messages/{context.AdminMessageId}/acknowledge")),
            Make(key, "seeded warning again", new HttpRequestMessage(HttpMethod.Post, $"/admin-thread/messages/{context.AdminMessageId}/acknowledge")),
            Make(key, "unknown message", new HttpRequestMessage(HttpMethod.Post, $"/admin-thread/messages/{Guid.NewGuid()}/acknowledge"))
        ];
    }

    private static IReadOnlyList<FixtureRequest> BuildLogin(FixtureContext context)
    {
        const string key = "POST auth/login";
        const string uri = "/auth/login";
        List<FixtureRequest> requests = [];

        for (int index = 0; index < context.RegisteredEmails.Count; index++)
            requests.Add(Make(key, $"wrong password for registered email {index}", JsonOf(HttpMethod.Post, uri, new { email = context.RegisteredEmails[index], password = wrongPassword })));

        requests.Add(Make(key, "unknown email", JsonOf(HttpMethod.Post, uri, new { email = unknownEmail, password = wrongPassword })));
        requests.Add(Make(key, "cookie sign-in requested", JsonOf(HttpMethod.Post, "/auth/login?useCookies=true", new { email = context.RegisteredEmails[0], password = wrongPassword })));

        return requests;
    }

    private static IReadOnlyList<FixtureRequest> BuildRefresh(FixtureContext context)
    {
        return [Make("POST auth/refresh", "garbage refresh token", JsonOf(HttpMethod.Post, "/auth/refresh", new { refreshToken = "garbage" }))];
    }

    private static IReadOnlyList<FixtureRequest> BuildStubs(FixtureContext context)
    {
        object body = new { email = context.RegisteredEmails[0], password = validPassword };
        List<FixtureRequest> requests =
        [
            Make("POST auth/register", "stubbed register", JsonOf(HttpMethod.Post, "/auth/register", body)),
            Make("GET auth/confirmEmail", "stubbed confirm email", new HttpRequestMessage(HttpMethod.Get, $"/auth/confirmEmail?userId={Guid.NewGuid()}&code=garbage")),
            Make("POST auth/resendConfirmationEmail", "stubbed resend confirmation", JsonOf(HttpMethod.Post, "/auth/resendConfirmationEmail", body)),
            Make("POST auth/forgotPassword", "stubbed forgot password", JsonOf(HttpMethod.Post, "/auth/forgotPassword", body)),
            Make("POST auth/resetPassword", "stubbed reset password", JsonOf(HttpMethod.Post, "/auth/resetPassword", body)),
            Make("POST auth/manage/2fa", "stubbed two factor", JsonOf(HttpMethod.Post, "/auth/manage/2fa", body)),
            Make("GET auth/manage/info", "stubbed read info", new HttpRequestMessage(HttpMethod.Get, "/auth/manage/info")),
            Make("POST auth/manage/info", "stubbed update info", JsonOf(HttpMethod.Post, "/auth/manage/info", body))
        ];

        return requests;
    }

    private static Dictionary<string, string> SightingFields(int status, int criticality, double latitude)
    {
        return SightingForm.Fields(status, criticality, latitude, 21.0122, "Sweep pigeon");
    }

    private static Dictionary<string, string> UpdateFields(int status, int criticality, string? description = null, bool? removePhoto = null)
    {
        return description is null
            ? SightingForm.UpdateFields(status, criticality, "Sweep pigeon", removePhoto: removePhoto)
            : SightingForm.UpdateFields(status, criticality, "Sweep pigeon", description, removePhoto: removePhoto);
    }

    private static void AddMalformed(List<FixtureRequest> requests, string key, HttpMethod method, string uri)
    {
        for (int index = 0; index < malformedBodies.Length; index++)
            requests.Add(Make(key, $"malformed body {index}", Json(method, uri, malformedBodies[index])));
    }

    private static void AddMalformedMultipart(List<FixtureRequest> requests, string key, HttpMethod method, string uri)
    {
        requests.Add(Make(key, "empty form", new HttpRequestMessage(method, uri) { Content = new MultipartFormDataContent() }));

        for (int index = 0; index < malformedBodies.Length; index++)
        {
            StringContent content = new(malformedBodies[index], Encoding.UTF8);
            content.Headers.ContentType = MediaTypeHeaderValue.Parse("multipart/form-data; boundary=sweep-boundary");
            requests.Add(Make(key, $"malformed multipart body {index}", new HttpRequestMessage(method, uri) { Content = content }));
        }
    }

    private static FixtureRequest Make(string key, string description, HttpRequestMessage message)
    {
        return new FixtureRequest(key, description, message);
    }

    private static HttpRequestMessage Json(HttpMethod method, string uri, string body)
    {
        HttpRequestMessage message = new(method, uri)
        {
            Content = new StringContent(body, Encoding.UTF8, "application/json")
        };

        return message;
    }

    private static HttpRequestMessage JsonOf(HttpMethod method, string uri, object body)
    {
        return Json(method, uri, JsonSerializer.Serialize(body));
    }

    private static string NewSuffix()
    {
        return Guid.NewGuid().ToString("N")[..8];
    }
}
