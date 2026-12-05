using System.Net;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Logging.Testing;

namespace PigeonWatch.IntegrationTests;

public sealed class AdminThreadContractTests : IDisposable
{
    private const string aliceEmail = "alice.adminthread@example.com";
    private const string aliceDisplayName = "AliceAdminThread";
    private const string bobEmail = "bob.adminthread@example.net";
    private const string bobDisplayName = "BobAdminThread";
    private const string carolEmail = "carol.adminthread@example.org";
    private const string carolDisplayName = "CarolAdminThread";
    private const string daveEmail = "dave.adminthread@example.com";
    private const string daveDisplayName = "DaveAdminThread";
    private const string password = "Passw0rd!admthr1";

    private readonly ManualTimeProvider clock = new(DateTimeOffset.FromUnixTimeSeconds(DateTimeOffset.UtcNow.ToUnixTimeSeconds()));
    private readonly PigeonWatchApiFactory factory;
    private readonly List<TestUser> users = [];
    private readonly CancellationToken cancellationToken = TestContext.Current.CancellationToken;

    public AdminThreadContractTests()
    {
        factory = new PigeonWatchApiFactory(clock, adminEmails: [aliceEmail, daveEmail]);
    }

    [Fact]
    public async Task A_member_gets_403_on_the_admin_routes_and_nothing_is_written()
    {
        World world = await SeedAsync();

        using HttpResponseMessage post = await AdminPostAsync(world.Carol, world.Bob.Id, new { text = "Please stop", isWarning = true });
        using HttpResponseMessage list = await world.Carol.Client.GetAsync(AdminMessagesUri(world.Bob.Id), cancellationToken);
        using HttpResponseMessage read = await AdminMarkReadAsync(world.Carol, world.Bob.Id, Now());
        using HttpResponseMessage bobThread = await world.Bob.Client.GetAsync("/admin-thread", cancellationToken);
        PendingWarningView? bobWarning = await GetPendingWarningAsync(world.Bob);

        Assert.Equal(HttpStatusCode.Forbidden, post.StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, list.StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, read.StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, bobThread.StatusCode);
        Assert.Null(bobWarning);
    }

    [Fact]
    public async Task An_admin_message_creates_the_thread_that_bob_reads_and_replies_to()
    {
        World world = await SeedAsync();

        using HttpResponseMessage post = await AdminPostAsync(world.Alice, world.Bob.Id, new { text = "  Please keep reports factual  " });
        MessageView posted = await ReadMessageAsync(post);
        DateTimeOffset postedAt = clock.GetUtcNow();
        clock.Advance(TimeSpan.FromSeconds(1));
        using HttpResponseMessage thread = await world.Bob.Client.GetAsync("/admin-thread", cancellationToken);
        ThreadView threadView = await ReadThreadAsync(thread);
        using HttpResponseMessage messages = await world.Bob.Client.GetAsync("/admin-thread/messages", cancellationToken);
        MessagePageView bobPage = await ReadMessagePageAsync(messages);
        using HttpResponseMessage reply = await MemberReplyAsync(world.Bob, new { text = "  Understood  ", isWarning = true });
        MessageView replied = await ReadMessageAsync(reply);
        using HttpResponseMessage adminList = await world.Alice.Client.GetAsync(AdminMessagesUri(world.Bob.Id), cancellationToken);
        MessagePageView alicePage = await ReadMessagePageAsync(adminList);

        Assert.Equal(HttpStatusCode.Created, post.StatusCode);
        Assert.Equal(AdminMessagesUri(world.Bob.Id), post.Headers.Location!.AbsolutePath, ignoreCase: true);
        Assert.Equal("Please keep reports factual", posted.Text);
        Assert.True(posted.IsFromAdmin);
        Assert.False(posted.IsWarning);
        Assert.Null(posted.AcknowledgedAt);
        Assert.Equal(postedAt.UtcDateTime, posted.CreatedAt.UtcDateTime);
        Assert.Equal(HttpStatusCode.OK, thread.StatusCode);
        Assert.Equal("no-store, private", NormalizedCacheControl(thread));
        Assert.Equal(postedAt.UtcDateTime, threadView.LastMessageAt.UtcDateTime);
        Assert.True(threadView.HasUnread);
        Assert.Equal(0, threadView.UnacknowledgedWarningCount);
        Assert.Equal(HttpStatusCode.OK, messages.StatusCode);
        Assert.Equal("no-store, private", NormalizedCacheControl(messages));
        Assert.Equal(1, bobPage.TotalCount);
        Assert.Equal(posted.Id, Assert.Single(bobPage.Items).Id);
        Assert.Equal(HttpStatusCode.Created, reply.StatusCode);
        Assert.Equal("/admin-thread/messages", reply.Headers.Location!.AbsolutePath, ignoreCase: true);
        Assert.Equal("Understood", replied.Text);
        Assert.False(replied.IsFromAdmin);
        Assert.False(replied.IsWarning);
        Assert.Equal(HttpStatusCode.OK, adminList.StatusCode);
        Assert.Equal("no-store, private", NormalizedCacheControl(adminList));
        Assert.Equal(2, alicePage.TotalCount);
        Assert.Equal([replied.Id, posted.Id], alicePage.Items.Select(item => item.Id));
        Assert.Equal([false, true], alicePage.Items.Select(item => item.IsFromAdmin));
    }

    [Fact]
    public async Task Messages_page_newest_first_and_an_invalid_page_is_400()
    {
        World world = await SeedAsync();

        for (int index = 0; index < 21; index++)
        {
            using HttpResponseMessage post = await AdminPostAsync(world.Alice, world.Bob.Id, new { text = $"Message {index}" });
            Assert.Equal(HttpStatusCode.Created, post.StatusCode);
            clock.Advance(TimeSpan.FromSeconds(1));
        }

        using HttpResponseMessage first = await world.Bob.Client.GetAsync("/admin-thread/messages", cancellationToken);
        MessagePageView firstPage = await ReadMessagePageAsync(first);
        using HttpResponseMessage second = await world.Bob.Client.GetAsync("/admin-thread/messages?page=2", cancellationToken);
        MessagePageView secondPage = await ReadMessagePageAsync(second);
        using HttpResponseMessage memberZero = await world.Bob.Client.GetAsync("/admin-thread/messages?page=0", cancellationToken);
        using HttpResponseMessage adminZero = await world.Alice.Client.GetAsync($"{AdminMessagesUri(world.Bob.Id)}?page=0", cancellationToken);

        Assert.Equal(20, firstPage.Items.Count);
        Assert.Equal(21, firstPage.TotalCount);
        Assert.Equal("Message 20", firstPage.Items[0].Text);
        Assert.Equal("Message 0", Assert.Single(secondPage.Items).Text);
        Assert.Equal(HttpStatusCode.BadRequest, memberZero.StatusCode);
        Assert.Equal(["InvalidPage"], await ReadErrorCodesAsync(memberZero));
        Assert.Equal(HttpStatusCode.BadRequest, adminZero.StatusCode);
        Assert.Equal(["InvalidPage"], await ReadErrorCodesAsync(adminZero));
    }

    [Fact]
    public async Task Carol_has_no_admin_thread_and_can_never_reach_bobs()
    {
        World world = await SeedAsync();
        using HttpResponseMessage warning = await AdminPostAsync(world.Alice, world.Bob.Id, new { text = "First warning", isWarning = true });
        MessageView bobWarning = await ReadMessageAsync(warning);

        using HttpResponseMessage thread = await world.Carol.Client.GetAsync("/admin-thread", cancellationToken);
        using HttpResponseMessage messages = await world.Carol.Client.GetAsync("/admin-thread/messages", cancellationToken);
        using HttpResponseMessage read = await MemberMarkReadAsync(world.Carol, Now());
        using HttpResponseMessage acknowledge = await AcknowledgeAsync(world.Carol, bobWarning.Id);
        using HttpResponseMessage bobThread = await world.Bob.Client.GetAsync("/admin-thread", cancellationToken);
        ThreadView bobView = await ReadThreadAsync(bobThread);
        PendingWarningView? pending = await GetPendingWarningAsync(world.Bob);

        Assert.Equal(HttpStatusCode.NotFound, thread.StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, messages.StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, read.StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, acknowledge.StatusCode);
        Assert.True(bobView.HasUnread);
        Assert.Equal(1, bobView.UnacknowledgedWarningCount);
        Assert.Equal(bobWarning.Id, pending?.Id);
    }

    [Fact]
    public async Task A_member_cannot_start_a_thread_and_the_admin_sees_an_empty_conversation()
    {
        World world = await SeedAsync();

        using HttpResponseMessage reply = await MemberReplyAsync(world.Bob, new { text = "Hello admin" });
        using HttpResponseMessage thread = await world.Bob.Client.GetAsync("/admin-thread", cancellationToken);
        using HttpResponseMessage adminList = await world.Alice.Client.GetAsync(AdminMessagesUri(world.Bob.Id), cancellationToken);
        MessagePageView alicePage = await ReadMessagePageAsync(adminList);
        using HttpResponseMessage adminRead = await AdminMarkReadAsync(world.Alice, world.Bob.Id, Now());

        Assert.Equal(HttpStatusCode.NotFound, reply.StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, thread.StatusCode);
        Assert.Equal(HttpStatusCode.OK, adminList.StatusCode);
        Assert.Empty(alicePage.Items);
        Assert.Equal(0, alicePage.TotalCount);
        Assert.Equal(HttpStatusCode.NotFound, adminRead.StatusCode);
    }

    [Fact]
    public async Task A_warning_is_the_pending_warning_until_acknowledged_and_then_the_next_one_follows()
    {
        World world = await SeedAsync();
        PendingWarningView? before = await GetPendingWarningAsync(world.Bob);
        using HttpResponseMessage firstPost = await AdminPostAsync(world.Alice, world.Bob.Id, new { text = "First warning", isWarning = true });
        MessageView first = await ReadMessageAsync(firstPost);
        DateTimeOffset firstAt = clock.GetUtcNow();
        clock.Advance(TimeSpan.FromSeconds(1));
        using HttpResponseMessage secondPost = await AdminPostAsync(world.Alice, world.Bob.Id, new { text = "Second warning", isWarning = true });
        MessageView second = await ReadMessageAsync(secondPost);
        clock.Advance(TimeSpan.FromSeconds(1));
        using HttpResponseMessage plainPost = await AdminPostAsync(world.Alice, world.Bob.Id, new { text = "Just a note" });

        PendingWarningView? pendingFirst = await GetPendingWarningAsync(world.Bob);
        ThreadView threadBefore = await ReadThreadAsync(await world.Bob.Client.GetAsync("/admin-thread", cancellationToken));
        clock.Advance(TimeSpan.FromSeconds(1));
        DateTimeOffset acknowledgedAt = clock.GetUtcNow();
        using HttpResponseMessage acknowledge = await AcknowledgeAsync(world.Bob, first.Id);
        MessageView acknowledged = await ReadMessageAsync(acknowledge);
        PendingWarningView? pendingSecond = await GetPendingWarningAsync(world.Bob);
        clock.Advance(TimeSpan.FromSeconds(1));
        using HttpResponseMessage again = await AcknowledgeAsync(world.Bob, first.Id);
        MessageView acknowledgedAgain = await ReadMessageAsync(again);
        using HttpResponseMessage acknowledgeSecond = await AcknowledgeAsync(world.Bob, second.Id);
        PendingWarningView? pendingAfter = await GetPendingWarningAsync(world.Bob);
        ThreadView threadAfter = await ReadThreadAsync(await world.Bob.Client.GetAsync("/admin-thread", cancellationToken));
        PendingWarningView? carolPending = await GetPendingWarningAsync(world.Carol);

        Assert.Null(before);
        Assert.Equal(HttpStatusCode.Created, firstPost.StatusCode);
        Assert.True(first.IsWarning);
        Assert.True(first.IsFromAdmin);
        Assert.Equal(HttpStatusCode.Created, plainPost.StatusCode);
        Assert.NotNull(pendingFirst);
        Assert.Equal(first.Id, pendingFirst.Id);
        Assert.Equal("First warning", pendingFirst.Text);
        Assert.Equal(firstAt.UtcDateTime, pendingFirst.CreatedAt.UtcDateTime);
        Assert.Equal(2, threadBefore.UnacknowledgedWarningCount);
        Assert.Equal(HttpStatusCode.OK, acknowledge.StatusCode);
        Assert.Equal(first.Id, acknowledged.Id);
        Assert.Equal(acknowledgedAt.UtcDateTime, acknowledged.AcknowledgedAt?.UtcDateTime);
        Assert.Equal(second.Id, pendingSecond?.Id);
        Assert.Equal(HttpStatusCode.OK, again.StatusCode);
        Assert.Equal(acknowledgedAt.UtcDateTime, acknowledgedAgain.AcknowledgedAt?.UtcDateTime);
        Assert.Equal(HttpStatusCode.OK, acknowledgeSecond.StatusCode);
        Assert.Null(pendingAfter);
        Assert.Equal(0, threadAfter.UnacknowledgedWarningCount);
        Assert.Null(carolPending);
    }

    [Fact]
    public async Task Acknowledging_a_non_warning_is_400_and_another_users_message_is_404()
    {
        World world = await SeedAsync();
        using HttpResponseMessage plainPost = await AdminPostAsync(world.Alice, world.Bob.Id, new { text = "Just a note" });
        MessageView plain = await ReadMessageAsync(plainPost);
        using HttpResponseMessage replyPost = await MemberReplyAsync(world.Bob, new { text = "Noted" });
        MessageView reply = await ReadMessageAsync(replyPost);
        using HttpResponseMessage carolPost = await AdminPostAsync(world.Alice, world.Carol.Id, new { text = "Carol warning", isWarning = true });
        MessageView carolWarning = await ReadMessageAsync(carolPost);

        using HttpResponseMessage acknowledgePlain = await AcknowledgeAsync(world.Bob, plain.Id);
        using HttpResponseMessage acknowledgeReply = await AcknowledgeAsync(world.Bob, reply.Id);
        using HttpResponseMessage acknowledgeCarols = await AcknowledgeAsync(world.Bob, carolWarning.Id);
        using HttpResponseMessage acknowledgeUnknown = await AcknowledgeAsync(world.Bob, Guid.NewGuid());
        PendingWarningView? carolPending = await GetPendingWarningAsync(world.Carol);

        Assert.Equal(HttpStatusCode.BadRequest, acknowledgePlain.StatusCode);
        Assert.Equal(["NotAWarning"], await ReadErrorCodesAsync(acknowledgePlain));
        Assert.Equal(HttpStatusCode.BadRequest, acknowledgeReply.StatusCode);
        Assert.Equal(["NotAWarning"], await ReadErrorCodesAsync(acknowledgeReply));
        Assert.Equal(HttpStatusCode.NotFound, acknowledgeCarols.StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, acknowledgeUnknown.StatusCode);
        Assert.Equal(carolWarning.Id, carolPending?.Id);
    }

    [Fact]
    public async Task Admin_targets_follow_the_moderation_rules_and_text_is_validated()
    {
        World world = await SeedAsync();
        TestUser dave = Track(await factory.CreateAdminAsync(daveEmail, password, daveDisplayName, cancellationToken));

        using HttpResponseMessage warnAdmin = await AdminPostAsync(world.Alice, dave.Id, new { text = "Warning", isWarning = true });
        using HttpResponseMessage messageAdmin = await AdminPostAsync(world.Alice, dave.Id, new { text = "Hello colleague" });
        using HttpResponseMessage messageSelf = await AdminPostAsync(world.Alice, world.Alice.Id, new { text = "Note to self" });
        using HttpResponseMessage warnSelf = await AdminPostAsync(world.Alice, world.Alice.Id, new { text = "Note to self", isWarning = true });
        using HttpResponseMessage unknown = await AdminPostAsync(world.Alice, Guid.NewGuid(), new { text = "Hello" });
        using HttpResponseMessage unknownList = await world.Alice.Client.GetAsync(AdminMessagesUri(Guid.NewGuid()), cancellationToken);
        using HttpResponseMessage unknownRead = await AdminMarkReadAsync(world.Alice, Guid.NewGuid(), Now());
        using HttpResponseMessage whitespace = await AdminPostAsync(world.Alice, world.Bob.Id, new { text = "   " });
        using HttpResponseMessage tooLong = await AdminPostAsync(world.Alice, world.Bob.Id, new { text = new string('x', 1001) });
        using HttpResponseMessage daveThread = await dave.Client.GetAsync("/admin-thread", cancellationToken);
        using HttpResponseMessage bobThread = await world.Bob.Client.GetAsync("/admin-thread", cancellationToken);

        Assert.Equal(HttpStatusCode.BadRequest, warnAdmin.StatusCode);
        Assert.Equal(["CannotModerateAdmin"], await ReadErrorCodesAsync(warnAdmin));
        Assert.Equal(HttpStatusCode.BadRequest, messageAdmin.StatusCode);
        Assert.Equal(["CannotModerateAdmin"], await ReadErrorCodesAsync(messageAdmin));
        Assert.Equal(HttpStatusCode.BadRequest, messageSelf.StatusCode);
        Assert.Equal(["CannotModerateSelf"], await ReadErrorCodesAsync(messageSelf));
        Assert.Equal(HttpStatusCode.BadRequest, warnSelf.StatusCode);
        Assert.Equal(["CannotModerateSelf"], await ReadErrorCodesAsync(warnSelf));
        Assert.Equal(HttpStatusCode.NotFound, unknown.StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, unknownList.StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, unknownRead.StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, whitespace.StatusCode);
        Assert.Equal(["MessageTextRequired"], await ReadErrorCodesAsync(whitespace));
        Assert.Equal(HttpStatusCode.BadRequest, tooLong.StatusCode);
        Assert.Equal(["Text"], await ReadErrorCodesAsync(tooLong));
        Assert.Equal(HttpStatusCode.NotFound, daveThread.StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, bobThread.StatusCode);
    }

    [Fact]
    public async Task Bobs_unread_count_counts_admin_messages_newer_than_his_marker_which_never_goes_back_or_past_now()
    {
        World world = await SeedAsync();
        using HttpResponseMessage firstPost = await AdminPostAsync(world.Alice, world.Bob.Id, new { text = "First" });
        MessageView first = await ReadMessageAsync(firstPost);
        clock.Advance(TimeSpan.FromSeconds(1));
        using HttpResponseMessage secondPost = await AdminPostAsync(world.Alice, world.Bob.Id, new { text = "Second" });
        clock.Advance(TimeSpan.FromSeconds(1));

        int beforeRead = await GetUnreadCountAsync(world.Bob);
        using HttpResponseMessage readFirst = await MemberMarkReadAsync(world.Bob, first.CreatedAt.ToString("O"));
        int afterFirst = await GetUnreadCountAsync(world.Bob);
        using HttpResponseMessage readNow = await MemberMarkReadAsync(world.Bob, Now());
        int afterNow = await GetUnreadCountAsync(world.Bob);
        using HttpResponseMessage readBack = await MemberMarkReadAsync(world.Bob, first.CreatedAt.ToString("O"));
        int afterBack = await GetUnreadCountAsync(world.Bob);
        ThreadView threadRead = await ReadThreadAsync(await world.Bob.Client.GetAsync("/admin-thread", cancellationToken));
        using HttpResponseMessage readFuture = await MemberMarkReadAsync(world.Bob, clock.GetUtcNow().AddDays(1).ToString("O"));
        await MemberReplyAsync(world.Bob, new { text = "My own reply" });
        int afterOwnReply = await GetUnreadCountAsync(world.Bob);
        clock.Advance(TimeSpan.FromSeconds(1));
        using HttpResponseMessage thirdPost = await AdminPostAsync(world.Alice, world.Bob.Id, new { text = "Third" });
        int afterThird = await GetUnreadCountAsync(world.Bob);
        ThreadView threadUnread = await ReadThreadAsync(await world.Bob.Client.GetAsync("/admin-thread", cancellationToken));
        using HttpResponseMessage missingSeenAt = await world.Bob.Client.PutAsJsonAsync("/admin-thread/read", new { }, cancellationToken);

        Assert.Equal(HttpStatusCode.Created, secondPost.StatusCode);
        Assert.Equal(2, beforeRead);
        Assert.Equal(HttpStatusCode.NoContent, readFirst.StatusCode);
        Assert.Empty(await readFirst.Content.ReadAsStringAsync(cancellationToken));
        Assert.Equal(1, afterFirst);
        Assert.Equal(HttpStatusCode.NoContent, readNow.StatusCode);
        Assert.Equal(0, afterNow);
        Assert.Equal(HttpStatusCode.NoContent, readBack.StatusCode);
        Assert.Equal(0, afterBack);
        Assert.False(threadRead.HasUnread);
        Assert.Equal(HttpStatusCode.NoContent, readFuture.StatusCode);
        Assert.Equal(0, afterOwnReply);
        Assert.Equal(HttpStatusCode.Created, thirdPost.StatusCode);
        Assert.Equal(1, afterThird);
        Assert.True(threadUnread.HasUnread);
        Assert.Equal(HttpStatusCode.BadRequest, missingSeenAt.StatusCode);
    }

    [Fact]
    public async Task The_admins_unread_count_sums_member_replies_on_the_shared_admin_side_and_sighting_threads()
    {
        World world = await SeedAsync();
        TestUser dave = Track(await factory.CreateAdminAsync(daveEmail, password, daveDisplayName, cancellationToken));
        Guid sightingId = await world.Alice.CreateSightingAsync(cancellationToken: cancellationToken);
        await world.Carol.StartThreadAsync(sightingId, "I can help catch it", cancellationToken);
        using HttpResponseMessage post = await AdminPostAsync(world.Alice, world.Bob.Id, new { text = "Please keep reports factual" });
        clock.Advance(TimeSpan.FromSeconds(1));
        using HttpResponseMessage firstReply = await MemberReplyAsync(world.Bob, new { text = "Understood" });
        MessageView first = await ReadMessageAsync(firstReply);
        clock.Advance(TimeSpan.FromSeconds(1));
        using HttpResponseMessage secondReply = await MemberReplyAsync(world.Bob, new { text = "Sorry" });
        clock.Advance(TimeSpan.FromSeconds(1));

        int aliceBefore = await GetUnreadCountAsync(world.Alice);
        int daveBefore = await GetUnreadCountAsync(dave);
        int bobCount = await GetUnreadCountAsync(world.Bob);
        using HttpResponseMessage readFirst = await AdminMarkReadAsync(dave, world.Bob.Id, first.CreatedAt.ToString("O"));
        int aliceAfterFirst = await GetUnreadCountAsync(world.Alice);
        using HttpResponseMessage readAll = await AdminMarkReadAsync(world.Alice, world.Bob.Id, clock.GetUtcNow().AddDays(1).ToString("O"));
        int aliceAfterAll = await GetUnreadCountAsync(world.Alice);
        int daveAfterAll = await GetUnreadCountAsync(dave);
        using HttpResponseMessage readBack = await AdminMarkReadAsync(world.Alice, world.Bob.Id, first.CreatedAt.ToString("O"));
        int aliceAfterBack = await GetUnreadCountAsync(world.Alice);
        using HttpResponseMessage adminMessage = await AdminPostAsync(dave, world.Bob.Id, new { text = "Second admin note" });
        int aliceAfterAdminMessage = await GetUnreadCountAsync(world.Alice);
        clock.Advance(TimeSpan.FromSeconds(1));
        using HttpResponseMessage thirdReply = await MemberReplyAsync(world.Bob, new { text = "One more thing" });
        int aliceAfterThird = await GetUnreadCountAsync(world.Alice);
        using HttpResponseMessage missingSeenAt = await world.Alice.Client.PutAsJsonAsync($"/admin/users/{world.Bob.Id}/read", new { }, cancellationToken);

        Assert.Equal(HttpStatusCode.Created, post.StatusCode);
        Assert.Equal(HttpStatusCode.Created, secondReply.StatusCode);
        Assert.Equal(3, aliceBefore);
        Assert.Equal(2, daveBefore);
        Assert.Equal(1, bobCount);
        Assert.Equal(HttpStatusCode.NoContent, readFirst.StatusCode);
        Assert.Equal(2, aliceAfterFirst);
        Assert.Equal(HttpStatusCode.NoContent, readAll.StatusCode);
        Assert.Equal(1, aliceAfterAll);
        Assert.Equal(0, daveAfterAll);
        Assert.Equal(HttpStatusCode.NoContent, readBack.StatusCode);
        Assert.Equal(1, aliceAfterBack);
        Assert.Equal(HttpStatusCode.Created, adminMessage.StatusCode);
        Assert.Equal(1, aliceAfterAdminMessage);
        Assert.Equal(HttpStatusCode.Created, thirdReply.StatusCode);
        Assert.Equal(2, aliceAfterThird);
        Assert.Equal(HttpStatusCode.BadRequest, missingSeenAt.StatusCode);
    }

    [Fact]
    public async Task A_banned_member_gets_401_from_the_gate_on_every_member_route()
    {
        World world = await SeedAsync();
        using HttpResponseMessage warningPost = await AdminPostAsync(world.Alice, world.Bob.Id, new { text = "Last warning", isWarning = true });
        MessageView warning = await ReadMessageAsync(warningPost);
        using HttpResponseMessage ban = await world.Alice.Client.PostAsJsonAsync($"/admin/users/{world.Bob.Id}/ban", new { reason = "Ignored warnings" }, cancellationToken);

        List<HttpResponseMessage> responses =
        [
            await world.Bob.Client.GetAsync("/admin-thread", cancellationToken),
            await world.Bob.Client.GetAsync("/admin-thread/messages", cancellationToken),
            await MemberReplyAsync(world.Bob, new { text = "Let me explain" }),
            await MemberMarkReadAsync(world.Bob, Now()),
            await AcknowledgeAsync(world.Bob, warning.Id)
        ];
        List<string> details = [];

        foreach (HttpResponseMessage response in responses)
            details.Add(await AccountApiClient.ReadDetailAsync(response, cancellationToken));

        Assert.Equal(HttpStatusCode.OK, ban.StatusCode);
        Assert.All(responses, response => Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode));
        Assert.All(details, detail => Assert.Equal("AccountBanned", detail));

        foreach (HttpResponseMessage response in responses)
            response.Dispose();
    }

    [Fact]
    public async Task No_response_carries_a_user_id_an_email_or_an_audit_field()
    {
        World world = await SeedAsync();
        using HttpResponseMessage plainPost = await AdminPostAsync(world.Alice, world.Bob.Id, new { text = "Please keep reports factual" });
        using HttpResponseMessage warningPost = await AdminPostAsync(world.Alice, world.Bob.Id, new { text = "Warning", isWarning = true });
        MessageView warning = await ReadMessageAsync(warningPost);
        using HttpResponseMessage reply = await MemberReplyAsync(world.Bob, new { text = "Understood" });
        using HttpResponseMessage acknowledge = await AcknowledgeAsync(world.Bob, warning.Id);
        using HttpResponseMessage thread = await world.Bob.Client.GetAsync("/admin-thread", cancellationToken);
        using HttpResponseMessage bobMessages = await world.Bob.Client.GetAsync("/admin-thread/messages", cancellationToken);
        using HttpResponseMessage aliceMessages = await world.Alice.Client.GetAsync(AdminMessagesUri(world.Bob.Id), cancellationToken);
        using HttpResponseMessage unreadCount = await world.Alice.Client.GetAsync("/threads/unread-count", cancellationToken);
        PendingWarningView? pending = await GetPendingWarningAsync(world.Bob);
        string pendingJson = await ReadPendingWarningJsonAsync(world.Bob);
        List<string> bodies =
        [
            await plainPost.Content.ReadAsStringAsync(cancellationToken),
            await warningPost.Content.ReadAsStringAsync(cancellationToken),
            await reply.Content.ReadAsStringAsync(cancellationToken),
            await acknowledge.Content.ReadAsStringAsync(cancellationToken),
            await thread.Content.ReadAsStringAsync(cancellationToken),
            await bobMessages.Content.ReadAsStringAsync(cancellationToken),
            await aliceMessages.Content.ReadAsStringAsync(cancellationToken),
            await unreadCount.Content.ReadAsStringAsync(cancellationToken),
            pendingJson
        ];
        string[] forbidden =
        [
            "senderId",
            "userId",
            "senderDisplayName",
            "createUser",
            "updateUser",
            "createDate",
            "updateDate",
            "email",
            world.Alice.Id.ToString("D"),
            world.Alice.Id.ToString("N"),
            world.Bob.Id.ToString("D"),
            world.Bob.Id.ToString("N"),
            aliceDisplayName,
            aliceEmail,
            bobEmail
        ];

        Assert.Equal(HttpStatusCode.Created, plainPost.StatusCode);
        Assert.Equal(HttpStatusCode.Created, reply.StatusCode);
        Assert.Equal(HttpStatusCode.OK, acknowledge.StatusCode);
        Assert.Equal(HttpStatusCode.OK, thread.StatusCode);
        Assert.Equal(HttpStatusCode.OK, bobMessages.StatusCode);
        Assert.Equal(HttpStatusCode.OK, aliceMessages.StatusCode);
        Assert.Equal(HttpStatusCode.OK, unreadCount.StatusCode);
        Assert.Null(pending);

        foreach (string body in bodies)
        {
            foreach (string needle in forbidden)
                Assert.DoesNotContain(needle, body, StringComparison.OrdinalIgnoreCase);
        }
    }

    [Fact]
    public async Task The_pending_warning_carries_only_id_text_and_creation_time()
    {
        World world = await SeedAsync();
        using HttpResponseMessage warningPost = await AdminPostAsync(world.Alice, world.Bob.Id, new { text = "Warning", isWarning = true });

        string pendingJson = await ReadPendingWarningJsonAsync(world.Bob);
        using JsonDocument document = JsonDocument.Parse(pendingJson);
        List<string> properties = document.RootElement.EnumerateObject().Select(property => property.Name).Order(StringComparer.Ordinal).ToList();

        Assert.Equal(HttpStatusCode.Created, warningPost.StatusCode);
        Assert.Equal(["createdAt", "id", "text"], properties);
    }

    [Fact]
    public async Task Failures_are_logged_at_the_mapped_levels()
    {
        World world = await SeedAsync();
        using HttpResponseMessage plainPost = await AdminPostAsync(world.Alice, world.Bob.Id, new { text = "Just a note" });
        MessageView plain = await ReadMessageAsync(plainPost);
        factory.ClearLogs();

        using HttpResponseMessage notAWarning = await AcknowledgeAsync(world.Bob, plain.Id);
        List<FakeLogRecord> notAWarningLogs = ControllerLogs();
        factory.ClearLogs();
        using HttpResponseMessage missingThread = await world.Carol.Client.GetAsync("/admin-thread", cancellationToken);
        List<FakeLogRecord> missingThreadLogs = ControllerLogs();
        factory.ClearLogs();
        using HttpResponseMessage missingThreadReply = await MemberReplyAsync(world.Carol, new { text = "Hello" });
        List<FakeLogRecord> missingThreadReplyLogs = ControllerLogs();
        factory.ClearLogs();
        using HttpResponseMessage whitespace = await MemberReplyAsync(world.Bob, new { text = "   " });
        List<FakeLogRecord> whitespaceLogs = ControllerLogs();
        factory.ClearLogs();
        using HttpResponseMessage warnSelf = await AdminPostAsync(world.Alice, world.Alice.Id, new { text = "Note", isWarning = true });
        List<FakeLogRecord> warnSelfLogs = ControllerLogs();

        Assert.Equal(HttpStatusCode.BadRequest, notAWarning.StatusCode);
        FakeLogRecord notAWarningLog = Assert.Single(notAWarningLogs);
        Assert.Equal(LogLevel.Warning, notAWarningLog.Level);
        Assert.Contains("NotAWarning", notAWarningLog.Message, StringComparison.Ordinal);
        Assert.Equal(HttpStatusCode.NotFound, missingThread.StatusCode);
        Assert.DoesNotContain(missingThreadLogs, record => record.Level >= LogLevel.Information);
        Assert.Equal(HttpStatusCode.NotFound, missingThreadReply.StatusCode);
        Assert.Equal(LogLevel.Information, Assert.Single(missingThreadReplyLogs).Level);
        Assert.Equal(HttpStatusCode.BadRequest, whitespace.StatusCode);
        Assert.Empty(whitespaceLogs);
        Assert.Equal(HttpStatusCode.BadRequest, warnSelf.StatusCode);
        FakeLogRecord warnSelfLog = Assert.Single(warnSelfLogs);
        Assert.Equal(LogLevel.Warning, warnSelfLog.Level);
        Assert.Contains("CannotModerateSelf", warnSelfLog.Message, StringComparison.Ordinal);
    }

    public void Dispose()
    {
        foreach (TestUser user in users)
            user.Dispose();

        factory.Dispose();
    }

    private static string AdminMessagesUri(Guid userId)
    {
        return $"/admin/users/{userId}/messages";
    }

    private static string NormalizedCacheControl(HttpResponseMessage response)
    {
        return string.Join(", ", response.Headers.CacheControl!.ToString().Split(',').Select(part => part.Trim()).Order(StringComparer.Ordinal));
    }

    private List<FakeLogRecord> ControllerLogs()
    {
        return factory.Logs.GetSnapshot()
            .Where(record => record.Category is not null && record.Category.StartsWith("PigeonWatch.WebApi.Controllers.Admin", StringComparison.Ordinal))
            .ToList();
    }

    private string Now()
    {
        return clock.GetUtcNow().ToString("O");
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

    private async Task<HttpResponseMessage> AdminPostAsync(TestUser admin, Guid userId, object body)
    {
        HttpResponseMessage response = await admin.Client.PostAsJsonAsync(AdminMessagesUri(userId), body, cancellationToken);

        return response;
    }

    private async Task<HttpResponseMessage> AdminMarkReadAsync(TestUser admin, Guid userId, string seenAt)
    {
        HttpResponseMessage response = await admin.Client.PutAsJsonAsync($"/admin/users/{userId}/read", new { seenAt }, cancellationToken);

        return response;
    }

    private async Task<HttpResponseMessage> MemberReplyAsync(TestUser member, object body)
    {
        HttpResponseMessage response = await member.Client.PostAsJsonAsync("/admin-thread/messages", body, cancellationToken);

        return response;
    }

    private async Task<HttpResponseMessage> MemberMarkReadAsync(TestUser member, string seenAt)
    {
        HttpResponseMessage response = await member.Client.PutAsJsonAsync("/admin-thread/read", new { seenAt }, cancellationToken);

        return response;
    }

    private async Task<HttpResponseMessage> AcknowledgeAsync(TestUser member, Guid messageId)
    {
        HttpResponseMessage response = await member.Client.PostAsync(
            $"/admin-thread/messages/{messageId}/acknowledge",
            new StringContent(string.Empty, Encoding.UTF8, "application/json"),
            cancellationToken);

        return response;
    }

    private async Task<int> GetUnreadCountAsync(TestUser user)
    {
        using HttpResponseMessage response = await user.Client.GetAsync("/threads/unread-count", cancellationToken);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);

        string body = await response.Content.ReadAsStringAsync(cancellationToken);
        using JsonDocument document = JsonDocument.Parse(body);

        return document.RootElement.GetProperty("count").GetInt32();
    }

    private async Task<PendingWarningView?> GetPendingWarningAsync(TestUser user)
    {
        string json = await ReadPendingWarningJsonAsync(user);
        using JsonDocument document = JsonDocument.Parse(json);

        if (document.RootElement.ValueKind == JsonValueKind.Null)
            return null;

        return new PendingWarningView(
            document.RootElement.GetProperty("id").GetGuid(),
            document.RootElement.GetProperty("text").GetString()!,
            document.RootElement.GetProperty("createdAt").GetDateTimeOffset());
    }

    private async Task<string> ReadPendingWarningJsonAsync(TestUser user)
    {
        using HttpResponseMessage response = await user.Client.GetAsync("/configuration/general", cancellationToken);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);

        string body = await response.Content.ReadAsStringAsync(cancellationToken);
        using JsonDocument document = JsonDocument.Parse(body);

        return document.RootElement.GetProperty("pendingWarning").GetRawText();
    }

    private async Task<string[]> ReadErrorCodesAsync(HttpResponseMessage response)
    {
        using HttpClient client = factory.CreateApiClient();
        string[] codes = await new AccountApiClient(client).ReadErrorCodesAsync(response, cancellationToken);

        return codes;
    }

    private async Task<ThreadView> ReadThreadAsync(HttpResponseMessage response)
    {
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);

        string body = await response.Content.ReadAsStringAsync(cancellationToken);
        using JsonDocument document = JsonDocument.Parse(body);
        JsonElement root = document.RootElement;

        return new ThreadView(
            root.GetProperty("id").GetGuid(),
            root.GetProperty("lastMessageAt").GetDateTimeOffset(),
            root.GetProperty("hasUnread").GetBoolean(),
            root.GetProperty("unacknowledgedWarningCount").GetInt32());
    }

    private async Task<MessageView> ReadMessageAsync(HttpResponseMessage response)
    {
        string body = await response.Content.ReadAsStringAsync(cancellationToken);

        Assert.True(response.IsSuccessStatusCode, $"Expected a success status but got {(int)response.StatusCode}: {body}");

        using JsonDocument document = JsonDocument.Parse(body);

        return ToMessage(document.RootElement);
    }

    private async Task<MessagePageView> ReadMessagePageAsync(HttpResponseMessage response)
    {
        string body = await response.Content.ReadAsStringAsync(cancellationToken);

        Assert.True(response.IsSuccessStatusCode, $"Expected a success status but got {(int)response.StatusCode}: {body}");

        using JsonDocument document = JsonDocument.Parse(body);
        List<MessageView> items = document.RootElement
            .GetProperty("items")
            .EnumerateArray()
            .Select(ToMessage)
            .ToList();
        int totalCount = document.RootElement.GetProperty("totalCount").GetInt32();

        return new MessagePageView(items, totalCount);
    }

    private static MessageView ToMessage(JsonElement element)
    {
        JsonElement acknowledgedAt = element.GetProperty("acknowledgedAt");

        return new MessageView(
            element.GetProperty("id").GetGuid(),
            element.GetProperty("text").GetString()!,
            element.GetProperty("createdAt").GetDateTimeOffset(),
            element.GetProperty("isFromAdmin").GetBoolean(),
            element.GetProperty("isWarning").GetBoolean(),
            acknowledgedAt.ValueKind == JsonValueKind.Null ? null : acknowledgedAt.GetDateTimeOffset());
    }

    private sealed record World(TestUser Alice, TestUser Bob, TestUser Carol);

    private sealed record ThreadView(Guid Id, DateTimeOffset LastMessageAt, bool HasUnread, int UnacknowledgedWarningCount);

    private sealed record MessageView(Guid Id, string Text, DateTimeOffset CreatedAt, bool IsFromAdmin, bool IsWarning, DateTimeOffset? AcknowledgedAt);

    private sealed record MessagePageView(IReadOnlyList<MessageView> Items, int TotalCount);

    private sealed record PendingWarningView(Guid Id, string Text, DateTimeOffset CreatedAt);
}
