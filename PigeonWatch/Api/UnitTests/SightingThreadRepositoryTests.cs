using System.Reflection;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Identity;
using Microsoft.Data.SqlClient;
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

public sealed class SightingThreadRepositoryTests : IDisposable
{
    private readonly SqliteConnection connection = new("DataSource=:memory:");
    private readonly UpperInvariantLookupNormalizer normalizer = new();
    private readonly ManualTimeProvider timeProvider = new(new DateTimeOffset(2026, 11, 7, 12, 0, 0, TimeSpan.Zero));
    private readonly CancellationToken cancellationToken = TestContext.Current.CancellationToken;

    public SightingThreadRepositoryTests()
    {
        connection.Open();
        using PigeonWatchDbContext db = CreateContext();
        db.Database.EnsureCreated();
    }

    [Fact]
    public async Task Get_sighting_owner_returns_the_reporter_or_null_for_an_unknown_sighting()
    {
        Guid ownerId = await CreateUserAsync("owner@example.com", "Alice");
        Guid sightingId = await CreateSightingAsync(ownerId);

        await using PigeonWatchDbContext db = CreateContext();
        ISightingThreadRepository repository = CreateRepository(db);

        Assert.Equal(ownerId, await repository.GetSightingOwnerAsync(sightingId, cancellationToken));
        Assert.Null(await repository.GetSightingOwnerAsync(Guid.NewGuid(), cancellationToken));
    }

    [Fact]
    public async Task Get_sighting_access_returns_the_reporter_and_the_removal_state_or_null_for_an_unknown_sighting()
    {
        Guid ownerId = await CreateUserAsync("owner@example.com", "Alice");
        Guid adminId = await CreateUserAsync("admin@example.com", "Admin");
        Guid visibleId = await CreateSightingAsync(ownerId);
        Guid removedId = await CreateSightingAsync(ownerId);
        DateTime removedAt = timeProvider.UtcNow.UtcDateTime;
        await RemoveSightingAsync(removedId, adminId, removedAt);

        await using PigeonWatchDbContext db = CreateContext();
        ISightingThreadRepository repository = CreateRepository(db);
        SightingAccess? removed = await repository.GetSightingAccessAsync(removedId, timeProvider.UtcNow.UtcDateTime, cancellationToken);

        Assert.Equal(new SightingAccess(ownerId, null, false), await repository.GetSightingAccessAsync(visibleId, timeProvider.UtcNow.UtcDateTime, cancellationToken));
        Assert.NotNull(removed);
        Assert.Equal(ownerId, removed.ReporterId);
        Assert.Equal(removedAt, removed.RemovedAt);
        Assert.Null(await repository.GetSightingAccessAsync(Guid.NewGuid(), timeProvider.UtcNow.UtcDateTime, cancellationToken));
    }

    [Fact]
    public async Task Every_thread_read_carries_whether_its_sighting_was_removed()
    {
        Guid ownerId = await CreateUserAsync("owner@example.com", "Alice");
        Guid participantId = await CreateUserAsync("participant@example.com", "Bob");
        Guid adminId = await CreateUserAsync("admin@example.com", "Admin");
        Guid removedSightingId = await CreateSightingAsync(ownerId);
        Guid visibleSightingId = await CreateSightingAsync(ownerId);
        SightingThread removedThread = (await StartAsync(removedSightingId, participantId, "Hello", timeProvider.UtcNow.UtcDateTime))!.Value.Thread;
        SightingThread visibleThread = (await StartAsync(visibleSightingId, participantId, "Hello", timeProvider.UtcNow.UtcDateTime.AddMinutes(1)))!.Value.Thread;
        await RemoveSightingAsync(removedSightingId, adminId, timeProvider.UtcNow.UtcDateTime.AddMinutes(2));

        await using PigeonWatchDbContext db = CreateContext();
        ISightingThreadRepository repository = CreateRepository(db);
        SightingThreadPage inbox = await repository.ListThreadsForUserAsync(participantId, 1, SightingMessageRules.PageSize, timeProvider.UtcNow.UtcDateTime, cancellationToken);
        SightingThreadPage sightingThreads = await repository.ListThreadsForSightingAsync(removedSightingId, ownerId, 1, SightingMessageRules.PageSize, timeProvider.UtcNow.UtcDateTime, cancellationToken);
        SightingThread? found = await repository.FindThreadAsync(removedSightingId, participantId, timeProvider.UtcNow.UtcDateTime, cancellationToken);
        SightingThread? forUser = await repository.GetThreadForUserAsync(removedSightingId, removedThread.Id, participantId, timeProvider.UtcNow.UtcDateTime, cancellationToken);
        (SightingThread Thread, SightingMessage Message)? appended = await StartAsync(removedSightingId, participantId, "Again", timeProvider.UtcNow.UtcDateTime.AddMinutes(3));

        Assert.False(removedThread.IsSightingRemoved);
        Assert.Equal([(visibleThread.Id, false), (removedThread.Id, true)], inbox.Items.Select(thread => (thread.Id, thread.IsSightingRemoved)));
        Assert.True(Assert.Single(sightingThreads.Items).IsSightingRemoved);
        Assert.True(found!.IsSightingRemoved);
        Assert.True(forUser!.IsSightingRemoved);
        Assert.True(appended!.Value.Thread.IsSightingRemoved);
    }

    [Fact]
    public async Task Start_creates_the_thread_and_its_first_message_with_display_names_and_utc_times()
    {
        Guid ownerId = await CreateUserAsync("owner@example.com", "Alice");
        Guid participantId = await CreateUserAsync("participant@example.com", "Bob");
        Guid sightingId = await CreateSightingAsync(ownerId, "Grey pigeon");
        DateTime now = timeProvider.UtcNow.UtcDateTime;

        (SightingThread Thread, SightingMessage Message)? started = await StartAsync(sightingId, participantId, "Can I help?", now);

        Assert.NotNull(started);
        SightingThread thread = started.Value.Thread;
        SightingMessage message = started.Value.Message;
        Assert.NotEqual(Guid.Empty, thread.Id);
        Assert.Equal(sightingId, thread.SightingId);
        Assert.Equal("Grey pigeon", thread.SightingName);
        Assert.Equal(ownerId, thread.OwnerId);
        Assert.Equal("Alice", thread.OwnerDisplayName);
        Assert.Equal(participantId, thread.ParticipantId);
        Assert.Equal("Bob", thread.ParticipantDisplayName);
        Assert.Equal(now, thread.LastMessageAt);
        Assert.Equal(DateTimeKind.Utc, thread.LastMessageAt.Kind);
        Assert.NotEqual(Guid.Empty, message.Id);
        Assert.Equal(thread.Id, message.ThreadId);
        Assert.Equal(participantId, message.SenderId);
        Assert.Equal("Bob", message.SenderDisplayName);
        Assert.Equal("Can I help?", message.Text);
        Assert.Equal(now, message.CreatedAt);
        Assert.Equal(DateTimeKind.Utc, message.CreatedAt.Kind);

        await using PigeonWatchDbContext db = CreateContext();

        Assert.Equal(thread, await CreateRepository(db).FindThreadAsync(sightingId, participantId, timeProvider.UtcNow.UtcDateTime, cancellationToken));
    }

    [Fact]
    public async Task Start_reuses_the_existing_thread_of_the_same_participant_and_moves_its_last_message_time()
    {
        Guid ownerId = await CreateUserAsync("owner@example.com", "Alice");
        Guid participantId = await CreateUserAsync("participant@example.com", "Bob");
        Guid sightingId = await CreateSightingAsync(ownerId);
        SightingThread first = (await StartAsync(sightingId, participantId, "First", timeProvider.UtcNow.UtcDateTime))!.Value.Thread;
        timeProvider.UtcNow = timeProvider.UtcNow.AddMinutes(5);
        DateTime later = timeProvider.UtcNow.UtcDateTime;

        (SightingThread Thread, SightingMessage Message)? second = await StartAsync(sightingId, participantId, "Second", later);

        Assert.NotNull(second);
        Assert.Equal(first.Id, second.Value.Thread.Id);
        Assert.Equal(later, second.Value.Thread.LastMessageAt);
        Assert.Equal(first.Id, second.Value.Message.ThreadId);

        await using PigeonWatchDbContext db = CreateContext();

        Assert.Equal(1, await db.SightingThreads.CountAsync(cancellationToken));
        Assert.Equal(2, await db.SightingMessages.CountAsync(cancellationToken));
    }

    [Fact]
    public async Task Start_returns_null_and_stores_nothing_when_the_participant_or_the_sighting_does_not_exist()
    {
        Guid ownerId = await CreateUserAsync("owner@example.com", "Alice");
        Guid participantId = await CreateUserAsync("participant@example.com", "Bob");
        Guid sightingId = await CreateSightingAsync(ownerId);

        Assert.Null(await StartAsync(sightingId, Guid.NewGuid(), "Ghost", timeProvider.UtcNow.UtcDateTime));
        Assert.Null(await StartAsync(Guid.NewGuid(), participantId, "Nowhere", timeProvider.UtcNow.UtcDateTime));

        await using PigeonWatchDbContext db = CreateContext();

        Assert.Equal(0, await db.SightingThreads.CountAsync(cancellationToken));
        Assert.Equal(0, await db.SightingMessages.CountAsync(cancellationToken));
    }

    [Fact]
    public async Task The_unique_index_rejects_a_second_thread_for_the_same_sighting_and_participant()
    {
        Guid ownerId = await CreateUserAsync("owner@example.com", "Alice");
        Guid participantId = await CreateUserAsync("participant@example.com", "Bob");
        Guid sightingId = await CreateSightingAsync(ownerId);
        await StartAsync(sightingId, participantId, "First", timeProvider.UtcNow.UtcDateTime);

        await using PigeonWatchDbContext db = CreateContext();
        db.SightingThreads.Add(new SightingThreadEntity
        {
            SightingId = sightingId,
            ParticipantId = participantId,
            LastMessageAt = timeProvider.UtcNow.UtcDateTime
        });

        await Assert.ThrowsAsync<DbUpdateException>(() => db.SaveChangesAsync(cancellationToken));
    }

    [Fact]
    public async Task Start_that_loses_the_unique_index_race_appends_to_the_winning_thread()
    {
        Guid ownerId = await CreateUserAsync("owner@example.com", "Alice");
        Guid participantId = await CreateUserAsync("participant@example.com", "Bob");
        Guid sightingId = await CreateSightingAsync(ownerId);
        DateTime now = timeProvider.UtcNow.UtcDateTime;
        SightingThread? winner = null;
        ConcurrentStartInterceptor interceptor = new(async () =>
        {
            winner = (await StartAsync(sightingId, participantId, "Winner", now))!.Value.Thread;

            return new DbUpdateException(
                "Duplicate thread.",
                CreateSqlException(2601, "Cannot insert duplicate key row in object 'dbo.SIGHTING_THREAD' with unique index 'IX_SIGHTING_THREAD_SIGHTING_ID_PARTICIPANT_ID'."));
        });

        await using (PigeonWatchDbContext racingDb = CreateContext(interceptor))
        {
            (SightingThread Thread, SightingMessage Message)? started = await CreateRepository(racingDb)
                .StartOrAppendAsync(sightingId, participantId, "Loser", now, cancellationToken);

            Assert.NotNull(started);
            Assert.NotNull(winner);
            Assert.Equal(winner.Id, started.Value.Thread.Id);
            Assert.Equal(winner.Id, started.Value.Message.ThreadId);
            Assert.Equal("Loser", started.Value.Message.Text);
        }

        await using PigeonWatchDbContext db = CreateContext();
        SightingMessagePage messages = await CreateRepository(db).ListMessagesAsync(sightingId, winner.Id, participantId, 1, SightingMessageRules.PageSize, cancellationToken);

        Assert.Equal(1, await db.SightingThreads.CountAsync(cancellationToken));
        Assert.Equal(2, messages.TotalCount);
        Assert.Equal(["Loser", "Winner"], messages.Items.Select(message => message.Text).Order());
    }

    [Fact]
    public async Task Start_does_not_swallow_a_duplicate_key_on_another_index()
    {
        Guid ownerId = await CreateUserAsync("owner@example.com", "Alice");
        Guid participantId = await CreateUserAsync("participant@example.com", "Bob");
        Guid sightingId = await CreateSightingAsync(ownerId);
        ConcurrentStartInterceptor interceptor = new(() =>
        {
            return Task.FromResult(new DbUpdateException(
                "Duplicate elsewhere.",
                CreateSqlException(2601, "Cannot insert duplicate key row in object 'dbo.OTHER' with unique index 'IX_OTHER'.")));
        });

        await using PigeonWatchDbContext racingDb = CreateContext(interceptor);

        await Assert.ThrowsAsync<DbUpdateException>(() => CreateRepository(racingDb)
            .StartOrAppendAsync(sightingId, participantId, "Text", timeProvider.UtcNow.UtcDateTime, cancellationToken));
    }

    [Fact]
    public async Task Get_thread_for_user_returns_the_thread_to_the_participant_and_the_owner_only()
    {
        Guid ownerId = await CreateUserAsync("owner@example.com", "Alice");
        Guid participantId = await CreateUserAsync("participant@example.com", "Bob");
        Guid outsiderId = await CreateUserAsync("outsider@example.com", "Carol");
        Guid sightingId = await CreateSightingAsync(ownerId);
        Guid otherSightingId = await CreateSightingAsync(ownerId);
        SightingThread thread = (await StartAsync(sightingId, participantId, "Hello", timeProvider.UtcNow.UtcDateTime))!.Value.Thread;

        await using PigeonWatchDbContext db = CreateContext();
        ISightingThreadRepository repository = CreateRepository(db);

        Assert.Equal(thread, await repository.GetThreadForUserAsync(sightingId, thread.Id, participantId, timeProvider.UtcNow.UtcDateTime, cancellationToken));
        Assert.Equal(thread with { HasUnread = true }, await repository.GetThreadForUserAsync(sightingId, thread.Id, ownerId, timeProvider.UtcNow.UtcDateTime, cancellationToken));
        Assert.Null(await repository.GetThreadForUserAsync(sightingId, thread.Id, outsiderId, timeProvider.UtcNow.UtcDateTime, cancellationToken));
        Assert.Null(await repository.GetThreadForUserAsync(otherSightingId, thread.Id, participantId, timeProvider.UtcNow.UtcDateTime, cancellationToken));
        Assert.Null(await repository.GetThreadForUserAsync(sightingId, Guid.NewGuid(), participantId, timeProvider.UtcNow.UtcDateTime, cancellationToken));
    }

    [Fact]
    public async Task Thread_is_visible_to_the_participant_and_the_owner_only()
    {
        Guid ownerId = await CreateUserAsync("owner@example.com", "Alice");
        Guid participantId = await CreateUserAsync("participant@example.com", "Bob");
        Guid outsiderId = await CreateUserAsync("outsider@example.com", "Carol");
        Guid sightingId = await CreateSightingAsync(ownerId);
        Guid otherSightingId = await CreateSightingAsync(ownerId);
        SightingThread thread = (await StartAsync(sightingId, participantId, "Hello", timeProvider.UtcNow.UtcDateTime))!.Value.Thread;

        await using PigeonWatchDbContext db = CreateContext();
        ISightingThreadRepository repository = CreateRepository(db);

        Assert.True(await repository.IsThreadVisibleToUserAsync(sightingId, thread.Id, participantId, cancellationToken));
        Assert.True(await repository.IsThreadVisibleToUserAsync(sightingId, thread.Id, ownerId, cancellationToken));
        Assert.False(await repository.IsThreadVisibleToUserAsync(sightingId, thread.Id, outsiderId, cancellationToken));
        Assert.False(await repository.IsThreadVisibleToUserAsync(otherSightingId, thread.Id, participantId, cancellationToken));
        Assert.False(await repository.IsThreadVisibleToUserAsync(sightingId, Guid.NewGuid(), participantId, cancellationToken));
    }

    [Fact]
    public async Task Find_thread_returns_only_the_thread_of_that_sighting_and_participant()
    {
        Guid ownerId = await CreateUserAsync("owner@example.com", "Alice");
        Guid participantId = await CreateUserAsync("participant@example.com", "Bob");
        Guid outsiderId = await CreateUserAsync("outsider@example.com", "Carol");
        Guid sightingId = await CreateSightingAsync(ownerId);
        Guid otherSightingId = await CreateSightingAsync(ownerId);
        SightingThread thread = (await StartAsync(sightingId, participantId, "Hello", timeProvider.UtcNow.UtcDateTime))!.Value.Thread;

        await using PigeonWatchDbContext db = CreateContext();
        ISightingThreadRepository repository = CreateRepository(db);

        Assert.Equal(thread, await repository.FindThreadAsync(sightingId, participantId, timeProvider.UtcNow.UtcDateTime, cancellationToken));
        Assert.Null(await repository.FindThreadAsync(sightingId, outsiderId, timeProvider.UtcNow.UtcDateTime, cancellationToken));
        Assert.Null(await repository.FindThreadAsync(sightingId, ownerId, timeProvider.UtcNow.UtcDateTime, cancellationToken));
        Assert.Null(await repository.FindThreadAsync(otherSightingId, participantId, timeProvider.UtcNow.UtcDateTime, cancellationToken));
    }

    [Fact]
    public async Task Append_by_the_owner_or_the_participant_stores_the_message_and_moves_the_last_message_time()
    {
        Guid ownerId = await CreateUserAsync("owner@example.com", "Alice");
        Guid participantId = await CreateUserAsync("participant@example.com", "Bob");
        Guid sightingId = await CreateSightingAsync(ownerId);
        SightingThread thread = (await StartAsync(sightingId, participantId, "Hello", timeProvider.UtcNow.UtcDateTime))!.Value.Thread;
        timeProvider.UtcNow = timeProvider.UtcNow.AddMinutes(1);
        DateTime replyTime = timeProvider.UtcNow.UtcDateTime;

        SightingMessage? reply = await AppendAsync(sightingId, thread.Id, ownerId, "Thanks", replyTime);

        Assert.NotNull(reply);
        Assert.Equal(thread.Id, reply.ThreadId);
        Assert.Equal(ownerId, reply.SenderId);
        Assert.Equal("Alice", reply.SenderDisplayName);
        Assert.Equal("Thanks", reply.Text);
        Assert.Equal(replyTime, reply.CreatedAt);

        timeProvider.UtcNow = timeProvider.UtcNow.AddMinutes(1);
        DateTime followUpTime = timeProvider.UtcNow.UtcDateTime;
        SightingMessage? followUp = await AppendAsync(sightingId, thread.Id, participantId, "On my way", followUpTime);

        Assert.NotNull(followUp);
        Assert.Equal("Bob", followUp.SenderDisplayName);

        await using PigeonWatchDbContext db = CreateContext();
        SightingThread? reloaded = await CreateRepository(db).FindThreadAsync(sightingId, participantId, timeProvider.UtcNow.UtcDateTime, cancellationToken);

        Assert.Equal(followUpTime, reloaded!.LastMessageAt);
        Assert.Equal(3, await db.SightingMessages.CountAsync(cancellationToken));
    }

    [Fact]
    public async Task Append_returns_null_and_writes_nothing_for_an_outsider_another_sighting_an_unknown_thread_or_a_missing_sender()
    {
        Guid ownerId = await CreateUserAsync("owner@example.com", "Alice");
        Guid participantId = await CreateUserAsync("participant@example.com", "Bob");
        Guid outsiderId = await CreateUserAsync("outsider@example.com", "Carol");
        Guid sightingId = await CreateSightingAsync(ownerId);
        Guid otherSightingId = await CreateSightingAsync(ownerId);
        SightingThread thread = (await StartAsync(sightingId, participantId, "Hello", timeProvider.UtcNow.UtcDateTime))!.Value.Thread;
        DateTime later = timeProvider.UtcNow.UtcDateTime.AddMinutes(1);

        Assert.Null(await AppendAsync(sightingId, thread.Id, outsiderId, "Let me in", later));
        Assert.Null(await AppendAsync(otherSightingId, thread.Id, participantId, "Wrong sighting", later));
        Assert.Null(await AppendAsync(sightingId, Guid.NewGuid(), participantId, "Unknown thread", later));
        Assert.Null(await AppendAsync(sightingId, thread.Id, Guid.NewGuid(), "Deleted user", later));

        await using PigeonWatchDbContext db = CreateContext();

        Assert.Equal(1, await db.SightingMessages.CountAsync(cancellationToken));
        Assert.Equal(thread, await CreateRepository(db).FindThreadAsync(sightingId, participantId, timeProvider.UtcNow.UtcDateTime, cancellationToken));
    }

    [Fact]
    public async Task List_threads_for_sighting_returns_all_threads_to_the_owner_the_own_thread_to_a_participant_and_none_to_an_outsider()
    {
        Guid ownerId = await CreateUserAsync("owner@example.com", "Alice");
        Guid bobId = await CreateUserAsync("bob@example.com", "Bob");
        Guid daveId = await CreateUserAsync("dave@example.com", "Dave");
        Guid outsiderId = await CreateUserAsync("outsider@example.com", "Carol");
        Guid sightingId = await CreateSightingAsync(ownerId);
        Guid otherSightingId = await CreateSightingAsync(ownerId);
        SightingThread bobThread = (await StartAsync(sightingId, bobId, "Bob here", timeProvider.UtcNow.UtcDateTime))!.Value.Thread;
        SightingThread daveThread = (await StartAsync(sightingId, daveId, "Dave here", timeProvider.UtcNow.UtcDateTime.AddMinutes(1)))!.Value.Thread;
        await StartAsync(otherSightingId, outsiderId, "Elsewhere", timeProvider.UtcNow.UtcDateTime.AddMinutes(2));

        await using PigeonWatchDbContext db = CreateContext();
        ISightingThreadRepository repository = CreateRepository(db);
        SightingThreadPage ownerPage = await repository.ListThreadsForSightingAsync(sightingId, ownerId, 1, SightingMessageRules.PageSize, timeProvider.UtcNow.UtcDateTime, cancellationToken);
        SightingThreadPage bobPage = await repository.ListThreadsForSightingAsync(sightingId, bobId, 1, SightingMessageRules.PageSize, timeProvider.UtcNow.UtcDateTime, cancellationToken);
        SightingThreadPage outsiderPage = await repository.ListThreadsForSightingAsync(sightingId, outsiderId, 1, SightingMessageRules.PageSize, timeProvider.UtcNow.UtcDateTime, cancellationToken);

        Assert.Equal([daveThread.Id, bobThread.Id], ownerPage.Items.Select(thread => thread.Id));
        Assert.Equal(2, ownerPage.TotalCount);
        Assert.Equal([bobThread.Id], bobPage.Items.Select(thread => thread.Id));
        Assert.Equal(1, bobPage.TotalCount);
        Assert.Empty(outsiderPage.Items);
        Assert.Equal(0, outsiderPage.TotalCount);
    }

    [Fact]
    public async Task List_threads_for_user_returns_threads_where_the_user_is_participant_or_owner_ordered_by_last_message()
    {
        Guid aliceId = await CreateUserAsync("alice@example.com", "Alice");
        Guid bobId = await CreateUserAsync("bob@example.com", "Bob");
        Guid outsiderId = await CreateUserAsync("outsider@example.com", "Carol");
        Guid aliceSightingId = await CreateSightingAsync(aliceId);
        Guid bobSightingId = await CreateSightingAsync(bobId);
        DateTime start = timeProvider.UtcNow.UtcDateTime;
        SightingThread bobOnAlice = (await StartAsync(aliceSightingId, bobId, "Bob to Alice", start))!.Value.Thread;
        SightingThread aliceOnBob = (await StartAsync(bobSightingId, aliceId, "Alice to Bob", start.AddMinutes(1)))!.Value.Thread;
        await AppendAsync(aliceSightingId, bobOnAlice.Id, aliceId, "Reply", start.AddMinutes(2));

        await using PigeonWatchDbContext db = CreateContext();
        ISightingThreadRepository repository = CreateRepository(db);
        SightingThreadPage alicePage = await repository.ListThreadsForUserAsync(aliceId, 1, SightingMessageRules.PageSize, timeProvider.UtcNow.UtcDateTime, cancellationToken);
        SightingThreadPage bobPage = await repository.ListThreadsForUserAsync(bobId, 1, SightingMessageRules.PageSize, timeProvider.UtcNow.UtcDateTime, cancellationToken);
        SightingThreadPage outsiderPage = await repository.ListThreadsForUserAsync(outsiderId, 1, SightingMessageRules.PageSize, timeProvider.UtcNow.UtcDateTime, cancellationToken);

        Assert.Equal([bobOnAlice.Id, aliceOnBob.Id], alicePage.Items.Select(thread => thread.Id));
        Assert.Equal(2, alicePage.TotalCount);
        Assert.Equal([bobOnAlice.Id, aliceOnBob.Id], bobPage.Items.Select(thread => thread.Id));
        Assert.Empty(outsiderPage.Items);
        Assert.Equal(0, outsiderPage.TotalCount);
    }

    [Fact]
    public async Task List_threads_breaks_a_last_message_tie_by_id_descending_and_pages()
    {
        Guid ownerId = await CreateUserAsync("owner@example.com", "Alice");
        Guid sightingId = await CreateSightingAsync(ownerId);
        DateTime now = timeProvider.UtcNow.UtcDateTime;
        List<Guid> threadIds = [];

        for (int index = 0; index < 3; index++)
        {
            Guid participantId = await CreateUserAsync($"participant{index}@example.com", $"Helper{index}");
            threadIds.Add((await StartAsync(sightingId, participantId, "Hi", now))!.Value.Thread.Id);
        }

        Guid[] expected = threadIds.OrderDescending().ToArray();

        await using PigeonWatchDbContext db = CreateContext();
        ISightingThreadRepository repository = CreateRepository(db);
        SightingThreadPage first = await repository.ListThreadsForUserAsync(ownerId, 1, 2, timeProvider.UtcNow.UtcDateTime, cancellationToken);
        SightingThreadPage second = await repository.ListThreadsForSightingAsync(sightingId, ownerId, 2, 2, timeProvider.UtcNow.UtcDateTime, cancellationToken);
        SightingThreadPage overflow = await repository.ListThreadsForUserAsync(ownerId, int.MaxValue, SightingMessageRules.PageSize, timeProvider.UtcNow.UtcDateTime, cancellationToken);

        Assert.Equal(expected.Take(2), first.Items.Select(thread => thread.Id));
        Assert.Equal(expected.Skip(2), second.Items.Select(thread => thread.Id));
        Assert.Equal(3, first.TotalCount);
        Assert.Empty(overflow.Items);
        Assert.Equal(3, overflow.TotalCount);
    }

    [Fact]
    public async Task List_threads_for_user_orders_and_pages_across_owned_and_participated_threads()
    {
        Guid aliceId = await CreateUserAsync("alice@example.com", "Alice");
        Guid bobId = await CreateUserAsync("bob@example.com", "Bob");
        Guid daveId = await CreateUserAsync("dave@example.com", "Dave");
        Guid aliceSightingId = await CreateSightingAsync(aliceId);
        Guid bobSightingId = await CreateSightingAsync(bobId);
        Guid daveSightingId = await CreateSightingAsync(daveId);
        DateTime start = timeProvider.UtcNow.UtcDateTime;
        SightingThread bobOnAlice = (await StartAsync(aliceSightingId, bobId, "Bob to Alice", start))!.Value.Thread;
        SightingThread aliceOnBob = (await StartAsync(bobSightingId, aliceId, "Alice to Bob", start.AddMinutes(1)))!.Value.Thread;
        SightingThread daveOnAlice = (await StartAsync(aliceSightingId, daveId, "Dave to Alice", start.AddMinutes(2)))!.Value.Thread;
        SightingThread aliceOnDave = (await StartAsync(daveSightingId, aliceId, "Alice to Dave", start.AddMinutes(3)))!.Value.Thread;
        await StartAsync(daveSightingId, bobId, "Bob to Dave", start.AddMinutes(4));
        await AppendAsync(aliceSightingId, bobOnAlice.Id, aliceId, "Reply", start.AddMinutes(5));

        await using PigeonWatchDbContext db = CreateContext();
        ISightingThreadRepository repository = CreateRepository(db);
        SightingThreadPage first = await repository.ListThreadsForUserAsync(aliceId, 1, 3, timeProvider.UtcNow.UtcDateTime, cancellationToken);
        SightingThreadPage second = await repository.ListThreadsForUserAsync(aliceId, 2, 3, timeProvider.UtcNow.UtcDateTime, cancellationToken);

        Assert.Equal([bobOnAlice.Id, aliceOnDave.Id, daveOnAlice.Id], first.Items.Select(thread => thread.Id));
        Assert.Equal([aliceOnBob.Id], second.Items.Select(thread => thread.Id));
        Assert.Equal([aliceId, daveId, aliceId], first.Items.Select(thread => thread.OwnerId));
        Assert.Equal(4, first.TotalCount);
        Assert.Equal(4, second.TotalCount);
    }

    [Fact]
    public async Task List_messages_returns_the_newest_first_with_an_id_tiebreak_and_pages_without_overflow()
    {
        Guid ownerId = await CreateUserAsync("owner@example.com", "Alice");
        Guid participantId = await CreateUserAsync("participant@example.com", "Bob");
        Guid sightingId = await CreateSightingAsync(ownerId);
        (SightingThread Thread, SightingMessage Message) started = (await StartAsync(sightingId, participantId, "One", timeProvider.UtcNow.UtcDateTime))!.Value;
        SightingMessage tied = (await AppendAsync(sightingId, started.Thread.Id, ownerId, "Two", timeProvider.UtcNow.UtcDateTime))!;
        Guid[] tiedIds = new[] { started.Message.Id, tied.Id }.OrderDescending().ToArray();
        List<Guid> newerFirst = [];

        for (int index = 0; index < 3; index++)
        {
            timeProvider.UtcNow = timeProvider.UtcNow.AddMinutes(1);
            SightingMessage message = (await AppendAsync(sightingId, started.Thread.Id, participantId, $"Later {index}", timeProvider.UtcNow.UtcDateTime))!;
            newerFirst.Insert(0, message.Id);
        }

        Guid[] expected = [.. newerFirst, .. tiedIds];

        await using PigeonWatchDbContext db = CreateContext();
        ISightingThreadRepository repository = CreateRepository(db);
        SightingMessagePage all = await repository.ListMessagesAsync(sightingId, started.Thread.Id, ownerId, 1, SightingMessageRules.PageSize, cancellationToken);
        SightingMessagePage second = await repository.ListMessagesAsync(sightingId, started.Thread.Id, participantId, 2, 2, cancellationToken);
        SightingMessagePage third = await repository.ListMessagesAsync(sightingId, started.Thread.Id, participantId, 3, 2, cancellationToken);
        SightingMessagePage pastTheEnd = await repository.ListMessagesAsync(sightingId, started.Thread.Id, participantId, 4, 2, cancellationToken);
        SightingMessagePage overflow = await repository.ListMessagesAsync(sightingId, started.Thread.Id, participantId, int.MaxValue, SightingMessageRules.PageSize, cancellationToken);

        Assert.Equal(expected, all.Items.Select(message => message.Id));
        Assert.Equal(5, all.TotalCount);
        Assert.Equal(expected.Skip(2).Take(2), second.Items.Select(message => message.Id));
        Assert.Equal(expected.Skip(4), third.Items.Select(message => message.Id));
        Assert.Empty(pastTheEnd.Items);
        Assert.Equal(5, pastTheEnd.TotalCount);
        Assert.Empty(overflow.Items);
        Assert.Equal(5, overflow.TotalCount);
    }

    [Fact]
    public async Task List_messages_returns_nothing_to_an_outsider_or_for_another_sighting()
    {
        Guid ownerId = await CreateUserAsync("owner@example.com", "Alice");
        Guid participantId = await CreateUserAsync("participant@example.com", "Bob");
        Guid outsiderId = await CreateUserAsync("outsider@example.com", "Carol");
        Guid sightingId = await CreateSightingAsync(ownerId);
        Guid otherSightingId = await CreateSightingAsync(ownerId);
        SightingThread thread = (await StartAsync(sightingId, participantId, "Private", timeProvider.UtcNow.UtcDateTime))!.Value.Thread;

        await using PigeonWatchDbContext db = CreateContext();
        ISightingThreadRepository repository = CreateRepository(db);
        SightingMessagePage outsiderPage = await repository.ListMessagesAsync(sightingId, thread.Id, outsiderId, 1, SightingMessageRules.PageSize, cancellationToken);
        SightingMessagePage otherSightingPage = await repository.ListMessagesAsync(otherSightingId, thread.Id, participantId, 1, SightingMessageRules.PageSize, cancellationToken);

        Assert.Empty(outsiderPage.Items);
        Assert.Equal(0, outsiderPage.TotalCount);
        Assert.Empty(otherSightingPage.Items);
        Assert.Equal(0, otherSightingPage.TotalCount);
    }

    [Fact]
    public async Task A_message_from_the_other_side_is_unread_until_marked_read_and_own_messages_never_are()
    {
        Guid ownerId = await CreateUserAsync("owner@example.com", "Alice");
        Guid participantId = await CreateUserAsync("participant@example.com", "Bob");
        Guid sightingId = await CreateSightingAsync(ownerId);
        SightingThread thread = (await StartAsync(sightingId, participantId, "Hello", timeProvider.UtcNow.UtcDateTime))!.Value.Thread;

        Assert.False(thread.HasUnread);
        Assert.False((await GetThreadAsync(sightingId, thread.Id, participantId))!.HasUnread);
        Assert.True((await GetThreadAsync(sightingId, thread.Id, ownerId))!.HasUnread);

        timeProvider.UtcNow = timeProvider.UtcNow.AddMinutes(1);
        Assert.True(await MarkReadAsync(sightingId, thread.Id, ownerId, timeProvider.UtcNow.UtcDateTime));

        Assert.False((await GetThreadAsync(sightingId, thread.Id, ownerId))!.HasUnread);

        timeProvider.UtcNow = timeProvider.UtcNow.AddMinutes(1);
        await AppendAsync(sightingId, thread.Id, participantId, "Still there?", timeProvider.UtcNow.UtcDateTime);

        Assert.True((await GetThreadAsync(sightingId, thread.Id, ownerId))!.HasUnread);
        Assert.False((await GetThreadAsync(sightingId, thread.Id, participantId))!.HasUnread);

        timeProvider.UtcNow = timeProvider.UtcNow.AddMinutes(1);
        await AppendAsync(sightingId, thread.Id, ownerId, "Yes", timeProvider.UtcNow.UtcDateTime);

        Assert.True((await GetThreadAsync(sightingId, thread.Id, ownerId))!.HasUnread);
        Assert.True((await GetThreadAsync(sightingId, thread.Id, participantId))!.HasUnread);
        Assert.Equal(1, await CountUnreadMessagesAsync(ownerId));
        Assert.Equal(1, await CountUnreadMessagesAsync(participantId));
    }

    [Fact]
    public async Task Starting_again_on_the_same_sighting_leaves_the_participants_unread_messages_unread()
    {
        Guid ownerId = await CreateUserAsync("owner@example.com", "Alice");
        Guid participantId = await CreateUserAsync("participant@example.com", "Bob");
        Guid sightingId = await CreateSightingAsync(ownerId);
        SightingThread thread = (await StartAsync(sightingId, participantId, "Hello", timeProvider.UtcNow.UtcDateTime))!.Value.Thread;
        timeProvider.UtcNow = timeProvider.UtcNow.AddMinutes(1);
        await AppendAsync(sightingId, thread.Id, ownerId, "Thanks", timeProvider.UtcNow.UtcDateTime);

        Assert.True((await GetThreadAsync(sightingId, thread.Id, participantId))!.HasUnread);

        timeProvider.UtcNow = timeProvider.UtcNow.AddMinutes(1);
        await StartAsync(sightingId, participantId, "On my way", timeProvider.UtcNow.UtcDateTime);

        Assert.True((await GetThreadAsync(sightingId, thread.Id, participantId))!.HasUnread);
        Assert.Equal(1, await CountUnreadMessagesAsync(participantId));
        Assert.True((await GetThreadAsync(sightingId, thread.Id, ownerId))!.HasUnread);
    }

    [Fact]
    public async Task Sending_a_message_does_not_change_the_senders_read_marker()
    {
        Guid ownerId = await CreateUserAsync("owner@example.com", "Alice");
        Guid participantId = await CreateUserAsync("participant@example.com", "Bob");
        Guid sightingId = await CreateSightingAsync(ownerId);
        SightingThread thread = (await StartAsync(sightingId, participantId, "Hello", timeProvider.UtcNow.UtcDateTime))!.Value.Thread;

        Assert.Equal((null, null), await ReadMarkersAsync(thread.Id));

        DateTime ownerSeenAt = timeProvider.UtcNow.UtcDateTime;
        timeProvider.UtcNow = timeProvider.UtcNow.AddMinutes(1);
        await MarkReadAsync(sightingId, thread.Id, ownerId, ownerSeenAt);
        timeProvider.UtcNow = timeProvider.UtcNow.AddMinutes(1);
        await AppendAsync(sightingId, thread.Id, participantId, "Still there?", timeProvider.UtcNow.UtcDateTime);
        timeProvider.UtcNow = timeProvider.UtcNow.AddMinutes(1);
        await AppendAsync(sightingId, thread.Id, ownerId, "Yes", timeProvider.UtcNow.UtcDateTime);
        timeProvider.UtcNow = timeProvider.UtcNow.AddMinutes(1);
        await StartAsync(sightingId, participantId, "On my way", timeProvider.UtcNow.UtcDateTime);

        Assert.Equal((ownerSeenAt, null), await ReadMarkersAsync(thread.Id));
        Assert.True((await GetThreadAsync(sightingId, thread.Id, participantId))!.HasUnread);
        Assert.True((await GetThreadAsync(sightingId, thread.Id, ownerId))!.HasUnread);
    }

    [Fact]
    public async Task Mark_read_never_lowers_the_marker()
    {
        Guid ownerId = await CreateUserAsync("owner@example.com", "Alice");
        Guid participantId = await CreateUserAsync("participant@example.com", "Bob");
        Guid sightingId = await CreateSightingAsync(ownerId);
        SightingThread thread = (await StartAsync(sightingId, participantId, "Hello", timeProvider.UtcNow.UtcDateTime))!.Value.Thread;
        DateTime earlier = timeProvider.UtcNow.UtcDateTime;
        timeProvider.UtcNow = timeProvider.UtcNow.AddMinutes(1);
        DateTime later = timeProvider.UtcNow.UtcDateTime;
        timeProvider.UtcNow = timeProvider.UtcNow.AddMinutes(1);

        Assert.True(await MarkReadAsync(sightingId, thread.Id, ownerId, later));
        Assert.True(await MarkReadAsync(sightingId, thread.Id, ownerId, earlier));

        Assert.Equal((later, null), await ReadMarkersAsync(thread.Id));
    }

    [Fact]
    public async Task Mark_read_caps_the_marker_at_the_current_time()
    {
        Guid ownerId = await CreateUserAsync("owner@example.com", "Alice");
        Guid participantId = await CreateUserAsync("participant@example.com", "Bob");
        Guid sightingId = await CreateSightingAsync(ownerId);
        SightingThread thread = (await StartAsync(sightingId, participantId, "Hello", timeProvider.UtcNow.UtcDateTime))!.Value.Thread;
        DateTime now = timeProvider.UtcNow.UtcDateTime;

        Assert.True(await MarkReadAsync(sightingId, thread.Id, participantId, now.AddHours(1)));

        Assert.Equal((null, now), await ReadMarkersAsync(thread.Id));
    }

    [Fact]
    public async Task A_counterpart_message_newer_than_the_seen_time_stays_unread()
    {
        Guid ownerId = await CreateUserAsync("owner@example.com", "Alice");
        Guid participantId = await CreateUserAsync("participant@example.com", "Bob");
        Guid sightingId = await CreateSightingAsync(ownerId);
        (SightingThread Thread, SightingMessage Message) first = (await StartAsync(sightingId, participantId, "First", timeProvider.UtcNow.UtcDateTime))!.Value;
        timeProvider.UtcNow = timeProvider.UtcNow.AddSeconds(1);
        await AppendAsync(sightingId, first.Thread.Id, participantId, "Second", timeProvider.UtcNow.UtcDateTime);
        timeProvider.UtcNow = timeProvider.UtcNow.AddSeconds(1);

        Assert.True(await MarkReadAsync(sightingId, first.Thread.Id, ownerId, first.Message.CreatedAt));

        Assert.True((await GetThreadAsync(sightingId, first.Thread.Id, ownerId))!.HasUnread);
        Assert.Equal(1, await CountUnreadMessagesAsync(ownerId));
    }

    [Fact]
    public async Task Mark_read_sets_only_the_callers_side_to_the_seen_time()
    {
        Guid ownerId = await CreateUserAsync("owner@example.com", "Alice");
        Guid participantId = await CreateUserAsync("participant@example.com", "Bob");
        Guid sightingId = await CreateSightingAsync(ownerId);
        SightingThread thread = (await StartAsync(sightingId, participantId, "Hello", timeProvider.UtcNow.UtcDateTime))!.Value.Thread;
        DateTime seenAt = timeProvider.UtcNow.UtcDateTime;
        timeProvider.UtcNow = timeProvider.UtcNow.AddMinutes(1);

        Assert.True(await MarkReadAsync(sightingId, thread.Id, ownerId, seenAt));

        (DateTime? OwnerLastReadAt, DateTime? ParticipantLastReadAt) markers = await ReadMarkersAsync(thread.Id);

        Assert.Equal(seenAt, markers.OwnerLastReadAt);
        Assert.Null(markers.ParticipantLastReadAt);
        Assert.False((await GetThreadAsync(sightingId, thread.Id, ownerId))!.HasUnread);
    }

    [Fact]
    public async Task Mark_read_returns_false_and_writes_nothing_for_an_outsider_another_sighting_or_an_unknown_thread()
    {
        Guid ownerId = await CreateUserAsync("owner@example.com", "Alice");
        Guid participantId = await CreateUserAsync("participant@example.com", "Bob");
        Guid outsiderId = await CreateUserAsync("outsider@example.com", "Carol");
        Guid sightingId = await CreateSightingAsync(ownerId);
        Guid otherSightingId = await CreateSightingAsync(ownerId);
        SightingThread thread = (await StartAsync(sightingId, participantId, "Hello", timeProvider.UtcNow.UtcDateTime))!.Value.Thread;
        (DateTime? OwnerLastReadAt, DateTime? ParticipantLastReadAt) before = await ReadMarkersAsync(thread.Id);
        DateTime later = timeProvider.UtcNow.UtcDateTime.AddMinutes(1);

        Assert.False(await MarkReadAsync(sightingId, thread.Id, outsiderId, later));
        Assert.False(await MarkReadAsync(otherSightingId, thread.Id, ownerId, later));
        Assert.False(await MarkReadAsync(sightingId, Guid.NewGuid(), ownerId, later));

        Assert.Equal(before, await ReadMarkersAsync(thread.Id));
        Assert.Null(before.OwnerLastReadAt);
        Assert.True((await GetThreadAsync(sightingId, thread.Id, ownerId))!.HasUnread);
    }

    [Fact]
    public async Task Count_unread_messages_counts_only_messages_from_the_other_side_newer_than_the_callers_marker()
    {
        Guid aliceId = await CreateUserAsync("alice@example.com", "Alice");
        Guid bobId = await CreateUserAsync("bob@example.com", "Bob");
        Guid daveId = await CreateUserAsync("dave@example.com", "Dave");
        Guid outsiderId = await CreateUserAsync("outsider@example.com", "Carol");
        Guid aliceSightingId = await CreateSightingAsync(aliceId);
        Guid bobSightingId = await CreateSightingAsync(bobId);
        SightingThread bobOnAlice = (await StartAsync(aliceSightingId, bobId, "Bob to Alice", timeProvider.UtcNow.UtcDateTime))!.Value.Thread;
        timeProvider.UtcNow = timeProvider.UtcNow.AddMinutes(1);
        await AppendAsync(aliceSightingId, bobOnAlice.Id, bobId, "Bob again", timeProvider.UtcNow.UtcDateTime);
        timeProvider.UtcNow = timeProvider.UtcNow.AddMinutes(1);
        await StartAsync(aliceSightingId, daveId, "Dave to Alice", timeProvider.UtcNow.UtcDateTime);
        timeProvider.UtcNow = timeProvider.UtcNow.AddMinutes(1);
        SightingThread aliceOnBob = (await StartAsync(bobSightingId, aliceId, "Alice to Bob", timeProvider.UtcNow.UtcDateTime))!.Value.Thread;

        Assert.Equal(3, await CountUnreadMessagesAsync(aliceId));
        Assert.Equal(1, await CountUnreadMessagesAsync(bobId));
        Assert.Equal(0, await CountUnreadMessagesAsync(daveId));
        Assert.Equal(0, await CountUnreadMessagesAsync(outsiderId));

        timeProvider.UtcNow = timeProvider.UtcNow.AddMinutes(1);
        await MarkReadAsync(aliceSightingId, bobOnAlice.Id, aliceId, timeProvider.UtcNow.UtcDateTime);

        Assert.Equal(1, await CountUnreadMessagesAsync(aliceId));
        Assert.Equal(1, await CountUnreadMessagesAsync(bobId));

        timeProvider.UtcNow = timeProvider.UtcNow.AddMinutes(1);
        await AppendAsync(aliceSightingId, bobOnAlice.Id, bobId, "Bob after the read", timeProvider.UtcNow.UtcDateTime);
        timeProvider.UtcNow = timeProvider.UtcNow.AddMinutes(1);
        await AppendAsync(bobSightingId, aliceOnBob.Id, aliceId, "Alice again", timeProvider.UtcNow.UtcDateTime);

        Assert.Equal(2, await CountUnreadMessagesAsync(aliceId));
        Assert.Equal(2, await CountUnreadMessagesAsync(bobId));
    }

    [Fact]
    public async Task Count_unread_messages_adds_the_owner_and_participant_sides_each_against_its_own_marker()
    {
        Guid aliceId = await CreateUserAsync("alice@example.com", "Alice");
        Guid bobId = await CreateUserAsync("bob@example.com", "Bob");
        Guid aliceSightingId = await CreateSightingAsync(aliceId);
        Guid bobSightingId = await CreateSightingAsync(bobId);
        SightingThread bobOnAlice = (await StartAsync(aliceSightingId, bobId, "Bob to Alice", timeProvider.UtcNow.UtcDateTime))!.Value.Thread;
        timeProvider.UtcNow = timeProvider.UtcNow.AddMinutes(1);
        SightingThread aliceOnBob = (await StartAsync(bobSightingId, aliceId, "Alice to Bob", timeProvider.UtcNow.UtcDateTime))!.Value.Thread;
        timeProvider.UtcNow = timeProvider.UtcNow.AddMinutes(1);
        await AppendAsync(bobSightingId, aliceOnBob.Id, bobId, "Bob replies", timeProvider.UtcNow.UtcDateTime);
        timeProvider.UtcNow = timeProvider.UtcNow.AddMinutes(1);
        await AppendAsync(bobSightingId, aliceOnBob.Id, bobId, "Bob again", timeProvider.UtcNow.UtcDateTime);

        Assert.Equal(3, await CountUnreadMessagesAsync(aliceId));
        Assert.Equal(1, await CountUnreadMessagesAsync(bobId));

        timeProvider.UtcNow = timeProvider.UtcNow.AddMinutes(1);
        await MarkReadAsync(bobSightingId, aliceOnBob.Id, aliceId, timeProvider.UtcNow.UtcDateTime);

        Assert.Equal(1, await CountUnreadMessagesAsync(aliceId));

        await MarkReadAsync(aliceSightingId, bobOnAlice.Id, aliceId, timeProvider.UtcNow.UtcDateTime);

        Assert.Equal(0, await CountUnreadMessagesAsync(aliceId));
        Assert.Equal(1, await CountUnreadMessagesAsync(bobId));
    }

    [Fact]
    public async Task List_threads_carry_has_unread_for_the_caller()
    {
        Guid ownerId = await CreateUserAsync("owner@example.com", "Alice");
        Guid bobId = await CreateUserAsync("bob@example.com", "Bob");
        Guid daveId = await CreateUserAsync("dave@example.com", "Dave");
        Guid sightingId = await CreateSightingAsync(ownerId);
        SightingThread bobThread = (await StartAsync(sightingId, bobId, "Bob here", timeProvider.UtcNow.UtcDateTime))!.Value.Thread;
        SightingThread daveThread = (await StartAsync(sightingId, daveId, "Dave here", timeProvider.UtcNow.UtcDateTime.AddMinutes(1)))!.Value.Thread;
        timeProvider.UtcNow = timeProvider.UtcNow.AddMinutes(2);
        await MarkReadAsync(sightingId, bobThread.Id, ownerId, timeProvider.UtcNow.UtcDateTime);

        await using PigeonWatchDbContext db = CreateContext();
        ISightingThreadRepository repository = CreateRepository(db);
        SightingThreadPage ownerInbox = await repository.ListThreadsForUserAsync(ownerId, 1, SightingMessageRules.PageSize, timeProvider.UtcNow.UtcDateTime, cancellationToken);
        SightingThreadPage ownerSighting = await repository.ListThreadsForSightingAsync(sightingId, ownerId, 1, SightingMessageRules.PageSize, timeProvider.UtcNow.UtcDateTime, cancellationToken);
        SightingThreadPage bobInbox = await repository.ListThreadsForUserAsync(bobId, 1, SightingMessageRules.PageSize, timeProvider.UtcNow.UtcDateTime, cancellationToken);

        Assert.Equal([(daveThread.Id, true), (bobThread.Id, false)], ownerInbox.Items.Select(thread => (thread.Id, thread.HasUnread)));
        Assert.Equal([(daveThread.Id, true), (bobThread.Id, false)], ownerSighting.Items.Select(thread => (thread.Id, thread.HasUnread)));
        Assert.Equal([(bobThread.Id, false)], bobInbox.Items.Select(thread => (thread.Id, thread.HasUnread)));
    }

    public void Dispose()
    {
        connection.Dispose();
    }

    private async Task<SightingThread?> GetThreadAsync(Guid sightingId, Guid threadId, Guid userId)
    {
        await using PigeonWatchDbContext db = CreateContext();

        return await CreateRepository(db).GetThreadForUserAsync(sightingId, threadId, userId, timeProvider.UtcNow.UtcDateTime, cancellationToken);
    }

    private async Task<bool> MarkReadAsync(Guid sightingId, Guid threadId, Guid userId, DateTime seenAt)
    {
        await using PigeonWatchDbContext db = CreateContext();

        return await CreateRepository(db).MarkReadAsync(sightingId, threadId, userId, seenAt, timeProvider.UtcNow.UtcDateTime, cancellationToken);
    }

    private async Task<int> CountUnreadMessagesAsync(Guid userId)
    {
        await using PigeonWatchDbContext db = CreateContext();

        return await CreateRepository(db).CountUnreadMessagesAsync(userId, cancellationToken);
    }

    private async Task<(DateTime? OwnerLastReadAt, DateTime? ParticipantLastReadAt)> ReadMarkersAsync(Guid threadId)
    {
        await using PigeonWatchDbContext db = CreateContext();
        SightingThreadEntity entity = await db.SightingThreads.AsNoTracking().SingleAsync(e => e.Id == threadId, cancellationToken);

        return (entity.OwnerLastReadAt, entity.ParticipantLastReadAt);
    }

    private async Task<(SightingThread Thread, SightingMessage Message)?> StartAsync(Guid sightingId, Guid participantId, string text, DateTime now)
    {
        await using PigeonWatchDbContext db = CreateContext();

        return await CreateRepository(db).StartOrAppendAsync(sightingId, participantId, text, now, cancellationToken);
    }

    private async Task<SightingMessage?> AppendAsync(Guid sightingId, Guid threadId, Guid senderId, string text, DateTime now)
    {
        await using PigeonWatchDbContext db = CreateContext();

        return await CreateRepository(db).AppendAsync(sightingId, threadId, senderId, text, now, cancellationToken);
    }

    private async Task RemoveSightingAsync(Guid sightingId, Guid removedBy, DateTime removedAt)
    {
        await using PigeonWatchDbContext db = CreateContext();
        Sighting? removed = await new SightingRepository(db, new SightingMapper()).RemoveAsync(sightingId, removedBy, removedAt, cancellationToken);

        Assert.NotNull(removed);
    }

    private async Task<Guid> CreateSightingAsync(Guid reporterId, string? name = null)
    {
        await using PigeonWatchDbContext db = CreateContext();
        ISightingRepository repository = new SightingRepository(db, new SightingMapper());
        Sighting? created = await repository.CreateAsync(
            new NewSighting(reporterId, name, "Limping near the fountain", "Cannot fly", 52.0, 21.0, SightingStatus.Spotted, SightingCriticality.Urgent),
            cancellationToken);

        Assert.NotNull(created);

        return created.Id;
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

    private ISightingThreadRepository CreateRepository(PigeonWatchDbContext db)
    {
        return new SightingThreadRepository(db, new SightingThreadMapper());
    }

    private PigeonWatchDbContext CreateContext(ConcurrentStartInterceptor? concurrentStart = null)
    {
        DbContextOptionsBuilder<PigeonWatchDbContext> builder = new DbContextOptionsBuilder<PigeonWatchDbContext>()
            .UseSqlite(connection)
            .AddInterceptors(new AuditSaveChangesInterceptor(
                new HttpContextCurrentUserProvider(new HttpContextAccessor(), NullLogger<HttpContextCurrentUserProvider>.Instance),
                timeProvider));

        if (concurrentStart is not null)
            builder.AddInterceptors(concurrentStart);

        return new PigeonWatchDbContext(builder.Options);
    }

    private static SqlException CreateSqlException(int number, string message)
    {
        ConstructorInfo errorConstructor = typeof(SqlError)
            .GetConstructors(BindingFlags.NonPublic | BindingFlags.Instance)
            .OrderBy(constructor => constructor.GetParameters().Length)
            .First();
        object?[] errorArguments = errorConstructor.GetParameters()
            .Select(parameter => ErrorArgument(parameter, number, message))
            .ToArray();
        SqlError error = (SqlError)errorConstructor.Invoke(errorArguments);

        SqlErrorCollection errors = (SqlErrorCollection)Activator.CreateInstance(typeof(SqlErrorCollection), nonPublic: true)!;
        typeof(SqlErrorCollection)
            .GetMethod("Add", BindingFlags.NonPublic | BindingFlags.Instance)!
            .Invoke(errors, [error]);

        MethodInfo createException = typeof(SqlException).GetMethod(
            "CreateException",
            BindingFlags.NonPublic | BindingFlags.Static,
            [typeof(SqlErrorCollection), typeof(string)])!;

        return (SqlException)createException.Invoke(null, [errors, "17.0.0"])!;
    }

    private static object? ErrorArgument(ParameterInfo parameter, int number, string message)
    {
        if (parameter.Name == "infoNumber")
            return number;

        if (parameter.Name == "errorMessage")
            return message;

        if (parameter.ParameterType == typeof(string))
            return string.Empty;

        return parameter.ParameterType.IsValueType ? Activator.CreateInstance(parameter.ParameterType) : null;
    }

    private sealed class ConcurrentStartInterceptor(Func<Task<DbUpdateException>> raceAsync) : SaveChangesInterceptor
    {
        private bool raced;

        public override async ValueTask<InterceptionResult<int>> SavingChangesAsync(DbContextEventData eventData, InterceptionResult<int> result, CancellationToken cancellationToken = default)
        {
            bool insertsThread = eventData.Context!.ChangeTracker.Entries<SightingThreadEntity>().Any(entry => entry.State == EntityState.Added);

            if (raced || !insertsThread)
                return result;

            raced = true;

            throw await raceAsync();
        }
    }
}
