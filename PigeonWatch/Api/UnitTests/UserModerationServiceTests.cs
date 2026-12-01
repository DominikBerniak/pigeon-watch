using NSubstitute;
using PigeonWatch.BusinessLogic.Services;
using PigeonWatch.BusinessObjects;
using PigeonWatch.Data.Repositories;

namespace PigeonWatch.UnitTests;

public class UserModerationServiceTests
{
    private const string reason = "Repeated abusive comments";

    private static readonly DateTimeOffset now = new(2026, 12, 1, 12, 0, 0, TimeSpan.Zero);
    private static readonly Guid adminId = Guid.NewGuid();
    private static readonly Guid targetId = Guid.NewGuid();

    private readonly IUserBanRepository userBanRepository = Substitute.For<IUserBanRepository>();
    private readonly IUserModerationRepository userModerationRepository = Substitute.For<IUserModerationRepository>();
    private readonly ManualTimeProvider timeProvider = new(now);
    private readonly CancellationToken cancellationToken = TestContext.Current.CancellationToken;

    public UserModerationServiceTests()
    {
        userModerationRepository
            .GetTargetAsync(targetId, Arg.Any<CancellationToken>())
            .Returns(new ModerationTarget(targetId, false));
        userModerationRepository
            .GetTargetAsync(adminId, Arg.Any<CancellationToken>())
            .Returns(new ModerationTarget(adminId, true));
        userBanRepository
            .BanAsync(Arg.Any<Guid>(), Arg.Any<DateTime?>(), Arg.Any<string>(), Arg.Any<Guid>(), Arg.Any<DateTime>(), Arg.Any<CancellationToken>())
            .Returns(call => new UserBan(
                Guid.NewGuid(),
                call.ArgAt<Guid>(0),
                call.ArgAt<DateTime?>(1),
                call.ArgAt<string>(2),
                call.ArgAt<DateTime>(4),
                call.ArgAt<Guid>(3),
                null));
    }

    [Fact]
    public async Task Ban_by_a_non_admin_is_not_admin_before_any_other_check()
    {
        UserBanResult result = await CreateService().BanAsync(adminId, false, Guid.NewGuid(), now.UtcDateTime.AddDays(-1), "  ", cancellationToken);

        AssertFailure(result, ModerationErrorCodes.NotAdmin);
        await AssertNothingTouchedAsync();
    }

    [Theory]
    [InlineData("")]
    [InlineData("   ")]
    public async Task Ban_with_an_empty_reason_is_ban_reason_required_before_the_end_check(string emptyReason)
    {
        UserBanResult result = await CreateService().BanAsync(adminId, true, Guid.NewGuid(), now.UtcDateTime.AddDays(-1), emptyReason, cancellationToken);

        AssertFailure(result, ModerationErrorCodes.BanReasonRequired);
        await AssertNothingTouchedAsync();
    }

    [Theory]
    [InlineData(0)]
    [InlineData(-1)]
    public async Task Ban_ending_at_or_before_now_is_ban_end_in_past_before_the_user_lookup(int secondsFromNow)
    {
        UserBanResult result = await CreateService().BanAsync(adminId, true, Guid.NewGuid(), now.UtcDateTime.AddSeconds(secondsFromNow), reason, cancellationToken);

        AssertFailure(result, ModerationErrorCodes.BanEndInPast);
        await AssertNothingTouchedAsync();
    }

    [Fact]
    public async Task Ban_of_an_unknown_user_is_user_not_found()
    {
        Guid unknownId = Guid.NewGuid();

        UserBanResult result = await CreateService().BanAsync(adminId, true, unknownId, now.UtcDateTime.AddDays(1), reason, cancellationToken);

        AssertFailure(result, ModerationErrorCodes.UserNotFound);
        await AssertNoWriteAsync();
    }

    [Fact]
    public async Task Ban_of_oneself_is_cannot_moderate_self_before_the_admin_check()
    {
        UserBanResult result = await CreateService().BanAsync(adminId, true, adminId, now.UtcDateTime.AddDays(1), reason, cancellationToken);

        AssertFailure(result, ModerationErrorCodes.CannotModerateSelf);
        await AssertNoWriteAsync();
    }

    [Fact]
    public async Task Ban_of_another_admin_is_cannot_moderate_admin()
    {
        Guid otherAdminId = Guid.NewGuid();
        userModerationRepository
            .GetTargetAsync(otherAdminId, Arg.Any<CancellationToken>())
            .Returns(new ModerationTarget(otherAdminId, true));

        UserBanResult result = await CreateService().BanAsync(adminId, true, otherAdminId, now.UtcDateTime.AddDays(1), reason, cancellationToken);

        AssertFailure(result, ModerationErrorCodes.CannotModerateAdmin);
        await AssertNoWriteAsync();
    }

    [Fact]
    public async Task Ban_writes_the_trimmed_reason_and_rotates_the_security_stamp()
    {
        DateTime endsAt = now.UtcDateTime.AddDays(7);

        UserBanResult result = await CreateService().BanAsync(adminId, true, targetId, endsAt, $"  {reason}  ", cancellationToken);

        Assert.True(result.Succeeded);
        Assert.Empty(result.Errors);
        Assert.NotNull(result.ActiveBan);
        Assert.Equal(reason, result.ActiveBan.Reason);
        Assert.Equal(endsAt, result.ActiveBan.EndsAt);
        Received.InOrder(() =>
        {
            userBanRepository.BanAsync(targetId, endsAt, reason, adminId, now.UtcDateTime, Arg.Any<CancellationToken>());
            userModerationRepository.RotateSecurityStampAsync(targetId, Arg.Any<CancellationToken>());
        });
    }

    [Fact]
    public async Task Permanent_ban_has_no_end()
    {
        UserBanResult result = await CreateService().BanAsync(adminId, true, targetId, null, reason, cancellationToken);

        Assert.True(result.Succeeded);
        Assert.NotNull(result.ActiveBan);
        Assert.Null(result.ActiveBan.EndsAt);
        await userBanRepository.Received(1).BanAsync(targetId, null, reason, adminId, now.UtcDateTime, Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task Unban_by_a_non_admin_is_not_admin_before_the_user_lookup()
    {
        UserBanResult result = await CreateService().UnbanAsync(adminId, false, targetId, cancellationToken);

        AssertFailure(result, ModerationErrorCodes.NotAdmin);
        await AssertNothingTouchedAsync();
    }

    [Fact]
    public async Task Unban_of_an_unknown_user_is_user_not_found()
    {
        UserBanResult result = await CreateService().UnbanAsync(adminId, true, Guid.NewGuid(), cancellationToken);

        AssertFailure(result, ModerationErrorCodes.UserNotFound);
        await userBanRepository.DidNotReceive().LiftActiveBanAsync(Arg.Any<Guid>(), Arg.Any<Guid>(), Arg.Any<DateTime>(), Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task Unban_lifts_the_active_ban_and_answers_no_active_ban()
    {
        UserBanResult result = await CreateService().UnbanAsync(adminId, true, targetId, cancellationToken);

        Assert.True(result.Succeeded);
        Assert.Null(result.ActiveBan);
        await userBanRepository.Received(1).LiftActiveBanAsync(targetId, adminId, now.UtcDateTime, Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task Unban_without_an_active_ban_succeeds()
    {
        userBanRepository
            .LiftActiveBanAsync(targetId, adminId, now.UtcDateTime, Arg.Any<CancellationToken>())
            .Returns((UserBan?)null);

        UserBanResult result = await CreateService().UnbanAsync(adminId, true, targetId, cancellationToken);

        Assert.True(result.Succeeded);
        Assert.Null(result.ActiveBan);
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task Is_banned_asks_the_repository_at_the_current_time(bool banned)
    {
        userBanRepository.IsUserBannedAsync(targetId, now.UtcDateTime, Arg.Any<CancellationToken>()).Returns(banned);

        bool result = await CreateService().IsBannedAsync(targetId, cancellationToken);

        Assert.Equal(banned, result);
    }

    [Fact]
    public async Task Get_active_ban_asks_the_repository_at_the_current_time()
    {
        UserBan ban = new(Guid.NewGuid(), targetId, null, reason, now.UtcDateTime, adminId, null);
        userBanRepository.GetActiveBanAsync(targetId, now.UtcDateTime, Arg.Any<CancellationToken>()).Returns(ban);

        UserBan? result = await CreateService().GetActiveBanAsync(targetId, cancellationToken);

        Assert.Same(ban, result);
    }

    private static void AssertFailure(UserBanResult result, string code)
    {
        Assert.False(result.Succeeded);
        Assert.Null(result.ActiveBan);
        Assert.Equal([code], result.Errors.Select(error => error.Code));
    }

    private async Task AssertNothingTouchedAsync()
    {
        await userModerationRepository.DidNotReceive().GetTargetAsync(Arg.Any<Guid>(), Arg.Any<CancellationToken>());
        await AssertNoWriteAsync();
    }

    private async Task AssertNoWriteAsync()
    {
        await userBanRepository.DidNotReceive().BanAsync(Arg.Any<Guid>(), Arg.Any<DateTime?>(), Arg.Any<string>(), Arg.Any<Guid>(), Arg.Any<DateTime>(), Arg.Any<CancellationToken>());
        await userBanRepository.DidNotReceive().LiftActiveBanAsync(Arg.Any<Guid>(), Arg.Any<Guid>(), Arg.Any<DateTime>(), Arg.Any<CancellationToken>());
        await userModerationRepository.DidNotReceive().RotateSecurityStampAsync(Arg.Any<Guid>(), Arg.Any<CancellationToken>());
    }

    private UserModerationService CreateService()
    {
        return new UserModerationService(userBanRepository, userModerationRepository, timeProvider);
    }
}
