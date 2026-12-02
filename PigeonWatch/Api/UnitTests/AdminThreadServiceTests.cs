using NSubstitute;
using PigeonWatch.BusinessLogic.Services;
using PigeonWatch.BusinessObjects;
using PigeonWatch.Data.Repositories;

namespace PigeonWatch.UnitTests;

public class AdminThreadServiceTests
{
    private const string text = "Please keep reports factual";

    private static readonly DateTimeOffset now = new(2026, 12, 2, 12, 0, 0, TimeSpan.Zero);
    private static readonly Guid adminId = Guid.NewGuid();
    private static readonly Guid memberId = Guid.NewGuid();
    private static readonly Guid otherAdminId = Guid.NewGuid();
    private static readonly Guid threadId = Guid.NewGuid();

    private readonly IAdminThreadRepository adminThreadRepository = Substitute.For<IAdminThreadRepository>();
    private readonly IUserModerationRepository userModerationRepository = Substitute.For<IUserModerationRepository>();
    private readonly ManualTimeProvider timeProvider = new(now);
    private readonly CancellationToken cancellationToken = TestContext.Current.CancellationToken;

    public AdminThreadServiceTests()
    {
        userModerationRepository
            .GetTargetAsync(memberId, Arg.Any<CancellationToken>())
            .Returns(new ModerationTarget(memberId, false));
        userModerationRepository
            .GetTargetAsync(adminId, Arg.Any<CancellationToken>())
            .Returns(new ModerationTarget(adminId, true));
        userModerationRepository
            .GetTargetAsync(otherAdminId, Arg.Any<CancellationToken>())
            .Returns(new ModerationTarget(otherAdminId, true));
        adminThreadRepository
            .PostAsAdminAsync(Arg.Any<Guid>(), Arg.Any<Guid>(), Arg.Any<string>(), Arg.Any<bool>(), Arg.Any<DateTime>(), Arg.Any<CancellationToken>())
            .Returns(call => Message(call.ArgAt<Guid>(1), call.ArgAt<string>(2), true, call.ArgAt<bool>(3), null));
    }

    [Fact]
    public async Task Post_by_a_non_admin_is_not_admin_before_any_other_check()
    {
        AdminMessageResult result = await CreateService().PostAsAdminAsync(adminId, false, adminId, "  ", true, cancellationToken);

        AssertFailure(result, ModerationErrorCodes.NotAdmin);
        await AssertNoLookupAsync();
        await AssertNoPostAsync();
    }

    [Theory]
    [InlineData("")]
    [InlineData("   ")]
    public async Task Post_with_empty_text_is_message_text_required_before_the_user_lookup(string emptyText)
    {
        AdminMessageResult result = await CreateService().PostAsAdminAsync(adminId, true, Guid.NewGuid(), emptyText, true, cancellationToken);

        AssertFailure(result, ModerationErrorCodes.MessageTextRequired);
        await AssertNoLookupAsync();
        await AssertNoPostAsync();
    }

    [Fact]
    public async Task Post_with_text_over_the_limit_after_trimming_is_message_text_too_long()
    {
        AdminMessageResult result = await CreateService().PostAsAdminAsync(adminId, true, memberId, new string('x', AdminMessageRules.TextMaxLength + 1), false, cancellationToken);

        AssertFailure(result, ModerationErrorCodes.MessageTextTooLong);
        await AssertNoPostAsync();
    }

    [Fact]
    public async Task Post_to_an_unknown_user_is_user_not_found()
    {
        AdminMessageResult result = await CreateService().PostAsAdminAsync(adminId, true, Guid.NewGuid(), text, true, cancellationToken);

        AssertFailure(result, ModerationErrorCodes.UserNotFound);
        await AssertNoPostAsync();
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task Post_to_oneself_is_cannot_moderate_self_before_the_admin_check(bool isWarning)
    {
        AdminMessageResult result = await CreateService().PostAsAdminAsync(adminId, true, adminId, text, isWarning, cancellationToken);

        AssertFailure(result, ModerationErrorCodes.CannotModerateSelf);
        await AssertNoPostAsync();
    }

    [Fact]
    public async Task A_warning_to_another_admin_is_cannot_moderate_admin()
    {
        AdminMessageResult result = await CreateService().PostAsAdminAsync(adminId, true, otherAdminId, text, true, cancellationToken);

        AssertFailure(result, ModerationErrorCodes.CannotModerateAdmin);
        await AssertNoPostAsync();
    }

    [Fact]
    public async Task A_plain_message_to_another_admin_is_written()
    {
        AdminMessageResult result = await CreateService().PostAsAdminAsync(adminId, true, otherAdminId, text, false, cancellationToken);

        Assert.True(result.Succeeded);
        await adminThreadRepository.Received(1).PostAsAdminAsync(otherAdminId, adminId, text, false, now.UtcDateTime, Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task A_warning_to_a_member_is_written_with_trimmed_text_at_the_current_time()
    {
        AdminMessageResult result = await CreateService().PostAsAdminAsync(adminId, true, memberId, $"  {text}  ", true, cancellationToken);

        Assert.True(result.Succeeded);
        Assert.NotNull(result.Message);
        Assert.True(result.Message.IsWarning);
        Assert.True(result.Message.IsFromAdmin);
        await adminThreadRepository.Received(1).PostAsAdminAsync(memberId, adminId, text, true, now.UtcDateTime, Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task Post_by_an_admin_whose_account_is_gone_is_sender_not_found()
    {
        adminThreadRepository
            .PostAsAdminAsync(memberId, adminId, text, false, Arg.Any<DateTime>(), Arg.Any<CancellationToken>())
            .Returns((AdminMessage?)null);

        AdminMessageResult result = await CreateService().PostAsAdminAsync(adminId, true, memberId, text, false, cancellationToken);

        AssertFailure(result, ModerationErrorCodes.SenderNotFound);
    }

    [Fact]
    public async Task Admin_list_checks_not_admin_then_the_page_then_the_user()
    {
        AdminMessagePageResult notAdmin = await CreateService().ListForAdminAsync(false, Guid.NewGuid(), 0, cancellationToken);
        AdminMessagePageResult invalidPage = await CreateService().ListForAdminAsync(true, Guid.NewGuid(), 0, cancellationToken);
        AdminMessagePageResult overflowingPage = await CreateService().ListForAdminAsync(true, memberId, int.MaxValue, cancellationToken);
        AdminMessagePageResult unknownUser = await CreateService().ListForAdminAsync(true, Guid.NewGuid(), 1, cancellationToken);

        Assert.Equal([ModerationErrorCodes.NotAdmin], notAdmin.Errors.Select(error => error.Code));
        Assert.Equal([ModerationErrorCodes.InvalidPage], invalidPage.Errors.Select(error => error.Code));
        Assert.Equal([ModerationErrorCodes.InvalidPage], overflowingPage.Errors.Select(error => error.Code));
        Assert.Equal([ModerationErrorCodes.UserNotFound], unknownUser.Errors.Select(error => error.Code));
        await adminThreadRepository.DidNotReceive().ListMessagesAsync(Arg.Any<Guid>(), Arg.Any<int>(), Arg.Any<int>(), Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task Admin_list_of_a_user_without_a_conversation_is_an_empty_page()
    {
        adminThreadRepository
            .ListMessagesAsync(memberId, 1, AdminMessageRules.PageSize, Arg.Any<CancellationToken>())
            .Returns((AdminMessagePage?)null);

        AdminMessagePageResult result = await CreateService().ListForAdminAsync(true, memberId, 1, cancellationToken);

        Assert.True(result.Succeeded);
        Assert.Empty(result.Page.Items);
        Assert.Equal(0, result.Page.TotalCount);
    }

    [Fact]
    public async Task Admin_mark_read_checks_not_admin_then_the_user_then_the_conversation()
    {
        adminThreadRepository
            .MarkAdminReadAsync(memberId, Arg.Any<DateTime>(), Arg.Any<DateTime>(), Arg.Any<CancellationToken>())
            .Returns(false);

        AdminThreadReadResult notAdmin = await CreateService().MarkReadAsAdminAsync(false, memberId, now.UtcDateTime, cancellationToken);
        AdminThreadReadResult unknownUser = await CreateService().MarkReadAsAdminAsync(true, Guid.NewGuid(), now.UtcDateTime, cancellationToken);
        AdminThreadReadResult noThread = await CreateService().MarkReadAsAdminAsync(true, memberId, now.UtcDateTime, cancellationToken);

        Assert.Equal([ModerationErrorCodes.NotAdmin], notAdmin.Errors.Select(error => error.Code));
        Assert.Equal([ModerationErrorCodes.UserNotFound], unknownUser.Errors.Select(error => error.Code));
        Assert.Equal([ModerationErrorCodes.AdminThreadNotFound], noThread.Errors.Select(error => error.Code));
        await adminThreadRepository.Received(1).MarkAdminReadAsync(memberId, now.UtcDateTime, now.UtcDateTime, Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task Member_routes_without_a_conversation_are_admin_thread_not_found()
    {
        AdminThreadResult thread = await CreateService().GetThreadAsync(memberId, cancellationToken);
        AdminMessagePageResult messages = await CreateService().ListMessagesAsync(memberId, 1, cancellationToken);
        AdminMessageResult reply = await CreateService().ReplyAsync(memberId, text, cancellationToken);
        AdminThreadReadResult read = await CreateService().MarkReadAsync(memberId, now.UtcDateTime, cancellationToken);

        Assert.Equal([ModerationErrorCodes.AdminThreadNotFound], thread.Errors.Select(error => error.Code));
        Assert.Equal([ModerationErrorCodes.AdminThreadNotFound], messages.Errors.Select(error => error.Code));
        Assert.Equal([ModerationErrorCodes.AdminThreadNotFound], reply.Errors.Select(error => error.Code));
        Assert.Equal([ModerationErrorCodes.AdminThreadNotFound], read.Errors.Select(error => error.Code));
    }

    [Fact]
    public async Task Member_reply_validates_the_text_before_the_conversation_lookup()
    {
        AdminMessageResult result = await CreateService().ReplyAsync(memberId, "   ", cancellationToken);

        AssertFailure(result, ModerationErrorCodes.MessageTextRequired);
        await adminThreadRepository.DidNotReceive().ReplyAsUserAsync(Arg.Any<Guid>(), Arg.Any<string>(), Arg.Any<DateTime>(), Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task Member_list_checks_the_page_first()
    {
        AdminMessagePageResult result = await CreateService().ListMessagesAsync(memberId, 0, cancellationToken);

        Assert.Equal([ModerationErrorCodes.InvalidPage], result.Errors.Select(error => error.Code));
        await adminThreadRepository.DidNotReceive().ListMessagesAsync(Arg.Any<Guid>(), Arg.Any<int>(), Arg.Any<int>(), Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task Acknowledging_an_unknown_or_foreign_message_is_message_not_found()
    {
        Guid messageId = Guid.NewGuid();

        AdminMessageResult result = await CreateService().AcknowledgeAsync(memberId, messageId, cancellationToken);

        AssertFailure(result, ModerationErrorCodes.MessageNotFound);
        await AssertNoAcknowledgeAsync();
    }

    [Theory]
    [InlineData(true, false)]
    [InlineData(false, true)]
    public async Task Acknowledging_a_plain_admin_message_or_an_own_message_is_not_a_warning(bool isFromAdmin, bool isWarning)
    {
        AdminMessage message = Message(isFromAdmin ? adminId : memberId, text, isFromAdmin, isWarning, null);
        adminThreadRepository.GetMessageForUserAsync(memberId, message.Id, Arg.Any<CancellationToken>()).Returns(message);

        AdminMessageResult result = await CreateService().AcknowledgeAsync(memberId, message.Id, cancellationToken);

        AssertFailure(result, ModerationErrorCodes.NotAWarning);
        await AssertNoAcknowledgeAsync();
    }

    [Fact]
    public async Task Acknowledging_a_warning_stamps_the_current_time()
    {
        AdminMessage warning = Message(adminId, text, true, true, null);
        AdminMessage acknowledged = warning with { AcknowledgedAt = now.UtcDateTime };
        adminThreadRepository.GetMessageForUserAsync(memberId, warning.Id, Arg.Any<CancellationToken>()).Returns(warning);
        adminThreadRepository.AcknowledgeAsync(memberId, warning.Id, now.UtcDateTime, Arg.Any<CancellationToken>()).Returns(acknowledged);

        AdminMessageResult result = await CreateService().AcknowledgeAsync(memberId, warning.Id, cancellationToken);

        Assert.True(result.Succeeded);
        Assert.Equal(acknowledged, result.Message);
    }

    [Fact]
    public async Task A_member_counts_only_their_own_side()
    {
        adminThreadRepository.CountUnreadForUserAsync(memberId, Arg.Any<CancellationToken>()).Returns(2);
        adminThreadRepository.CountUnreadForAdminsAsync(Arg.Any<Guid>(), Arg.Any<CancellationToken>()).Returns(5);

        int count = await CreateService().CountUnreadMessagesAsync(memberId, false, cancellationToken);

        Assert.Equal(2, count);
        await adminThreadRepository.DidNotReceive().CountUnreadForAdminsAsync(Arg.Any<Guid>(), Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task An_admin_adds_the_shared_admin_side_without_their_own_conversation()
    {
        adminThreadRepository.CountUnreadForUserAsync(adminId, Arg.Any<CancellationToken>()).Returns(1);
        adminThreadRepository.CountUnreadForAdminsAsync(adminId, Arg.Any<CancellationToken>()).Returns(3);

        int count = await CreateService().CountUnreadMessagesAsync(adminId, true, cancellationToken);

        Assert.Equal(4, count);
    }

    [Fact]
    public async Task The_pending_warning_comes_from_the_repository()
    {
        PendingWarning warning = new(Guid.NewGuid(), text, now.UtcDateTime);
        adminThreadRepository.GetPendingWarningAsync(memberId, Arg.Any<CancellationToken>()).Returns(warning);

        PendingWarning? pending = await CreateService().GetPendingWarningAsync(memberId, cancellationToken);

        Assert.Equal(warning, pending);
    }

    [Fact]
    public async Task List_for_admins_by_a_non_admin_is_not_admin_before_the_page_check()
    {
        AdminThreadPageResult result = await CreateService().ListForAdminsAsync(adminId, false, 0, cancellationToken);

        Assert.False(result.Succeeded);
        Assert.Equal([ModerationErrorCodes.NotAdmin], result.Errors.Select(error => error.Code));
        await adminThreadRepository.DidNotReceive().ListForAdminsAsync(Arg.Any<Guid>(), Arg.Any<int>(), Arg.Any<int>(), Arg.Any<CancellationToken>());
    }

    [Theory]
    [InlineData(0)]
    [InlineData(-1)]
    [InlineData(int.MaxValue)]
    public async Task List_for_admins_with_an_invalid_page_is_invalid_page_before_the_query(int page)
    {
        AdminThreadPageResult result = await CreateService().ListForAdminsAsync(adminId, true, page, cancellationToken);

        Assert.False(result.Succeeded);
        Assert.Equal([ModerationErrorCodes.InvalidPage], result.Errors.Select(error => error.Code));
        await adminThreadRepository.DidNotReceive().ListForAdminsAsync(Arg.Any<Guid>(), Arg.Any<int>(), Arg.Any<int>(), Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task List_for_admins_excludes_the_callers_own_thread_and_uses_the_page_size()
    {
        AdminThreadPage page = new([new AdminThreadSummary(memberId, "Bob", now.UtcDateTime, true)], 1);
        adminThreadRepository
            .ListForAdminsAsync(adminId, 2, AdminMessageRules.PageSize, Arg.Any<CancellationToken>())
            .Returns(page);

        AdminThreadPageResult result = await CreateService().ListForAdminsAsync(adminId, true, 2, cancellationToken);

        Assert.True(result.Succeeded);
        Assert.Same(page, result.Page);
    }

    private static AdminMessage Message(Guid senderId, string messageText, bool isFromAdmin, bool isWarning, DateTime? acknowledgedAt)
    {
        return new AdminMessage(Guid.NewGuid(), threadId, senderId, messageText, now.UtcDateTime, isFromAdmin, isWarning, acknowledgedAt);
    }

    private static void AssertFailure(AdminMessageResult result, string code)
    {
        Assert.False(result.Succeeded);
        Assert.Null(result.Message);
        Assert.Equal([code], result.Errors.Select(error => error.Code));
    }

    private async Task AssertNoLookupAsync()
    {
        await userModerationRepository.DidNotReceive().GetTargetAsync(Arg.Any<Guid>(), Arg.Any<CancellationToken>());
    }

    private async Task AssertNoPostAsync()
    {
        await adminThreadRepository.DidNotReceive().PostAsAdminAsync(Arg.Any<Guid>(), Arg.Any<Guid>(), Arg.Any<string>(), Arg.Any<bool>(), Arg.Any<DateTime>(), Arg.Any<CancellationToken>());
    }

    private async Task AssertNoAcknowledgeAsync()
    {
        await adminThreadRepository.DidNotReceive().AcknowledgeAsync(Arg.Any<Guid>(), Arg.Any<Guid>(), Arg.Any<DateTime>(), Arg.Any<CancellationToken>());
    }

    private AdminThreadService CreateService()
    {
        return new AdminThreadService(adminThreadRepository, userModerationRepository, timeProvider);
    }
}
