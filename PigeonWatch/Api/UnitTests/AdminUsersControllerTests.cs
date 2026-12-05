using System.Security.Claims;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Infrastructure;
using Microsoft.AspNetCore.Mvc.ModelBinding;
using Microsoft.Extensions.Logging;
using NSubstitute;
using PigeonWatch.BusinessLogic.Services;
using PigeonWatch.BusinessObjects;
using PigeonWatch.WebApi.Controllers;
using PigeonWatch.WebApi.Models;
using PigeonWatch.WebApi.ViewModelCreators;

namespace PigeonWatch.UnitTests;

public class AdminUsersControllerTests
{
    private readonly IUserModerationService userModerationService = Substitute.For<IUserModerationService>();
    private readonly IAdminThreadService adminThreadService = Substitute.For<IAdminThreadService>();
    private readonly ILogger<AdminUsersController> logger = Substitute.For<ILogger<AdminUsersController>>();
    private readonly CancellationToken cancellationToken = TestContext.Current.CancellationToken;
    private readonly Guid adminId = Guid.NewGuid();
    private readonly Guid targetId = Guid.NewGuid();

    [Fact]
    public async Task Post_message_passes_the_role_claim_and_returns_403_logged_at_warning_for_a_non_admin()
    {
        adminThreadService.PostAsAdminAsync(adminId, false, targetId, "Hi", false, Arg.Any<CancellationToken>())
            .Returns(AdminMessageResult.Failure([Error(ModerationErrorCodes.NotAdmin)]));
        AdminUsersController controller = CreateController(Authenticated(adminId));

        ActionResult<AdminMessageModel> result = await controller.PostMessage(targetId, Message("Hi"), cancellationToken);

        Assert.Equal(StatusCodes.Status403Forbidden, Assert.IsType<StatusCodeResult>(result.Result).StatusCode);
        Assert.Equal([LogLevel.Warning], LoggedLevels());
    }

    [Fact]
    public async Task Post_message_returns_404_logged_at_information_for_an_unknown_user()
    {
        adminThreadService.PostAsAdminAsync(adminId, true, targetId, "Hi", false, Arg.Any<CancellationToken>())
            .Returns(AdminMessageResult.Failure([Error(ModerationErrorCodes.UserNotFound)]));
        AdminUsersController controller = CreateController(AuthenticatedAdmin(adminId));

        ActionResult<AdminMessageModel> result = await controller.PostMessage(targetId, Message("Hi"), cancellationToken);

        Assert.IsType<NotFoundResult>(result.Result);
        Assert.Equal([LogLevel.Information], LoggedLevels());
    }

    [Fact]
    public async Task Post_message_returns_401_logged_at_warning_when_the_admin_no_longer_exists()
    {
        adminThreadService.PostAsAdminAsync(adminId, true, targetId, "Hi", false, Arg.Any<CancellationToken>())
            .Returns(AdminMessageResult.Failure([Error(ModerationErrorCodes.SenderNotFound)]));
        AdminUsersController controller = CreateController(AuthenticatedAdmin(adminId));

        ActionResult<AdminMessageModel> result = await controller.PostMessage(targetId, Message("Hi"), cancellationToken);

        Assert.IsType<UnauthorizedResult>(result.Result);
        Assert.Equal([LogLevel.Warning], LoggedLevels());
    }

    [Theory]
    [InlineData(ModerationErrorCodes.CannotModerateAdmin)]
    [InlineData(ModerationErrorCodes.CannotModerateSelf)]
    public async Task Post_message_returns_400_logged_at_warning_for_a_target_that_cannot_be_moderated(string code)
    {
        adminThreadService.PostAsAdminAsync(adminId, true, targetId, "Hi", true, Arg.Any<CancellationToken>())
            .Returns(AdminMessageResult.Failure([Error(code)]));
        AdminUsersController controller = CreateController(AuthenticatedAdmin(adminId));

        ActionResult<AdminMessageModel> result = await controller.PostMessage(targetId, Message("Hi", isWarning: true), cancellationToken);

        ValidationProblemDetails problem = Assert.IsType<ValidationProblemDetails>(Assert.IsType<BadRequestObjectResult>(result.Result).Value);
        Assert.Equal([code], problem.Errors.Keys);
        Assert.Equal([LogLevel.Warning], LoggedLevels());
    }

    [Fact]
    public async Task Post_message_returns_400_without_a_log_for_blank_text()
    {
        adminThreadService.PostAsAdminAsync(adminId, true, targetId, " ", false, Arg.Any<CancellationToken>())
            .Returns(AdminMessageResult.Failure([Error(ModerationErrorCodes.MessageTextRequired)]));
        AdminUsersController controller = CreateController(AuthenticatedAdmin(adminId));

        ActionResult<AdminMessageModel> result = await controller.PostMessage(targetId, Message(" "), cancellationToken);

        ValidationProblemDetails problem = Assert.IsType<ValidationProblemDetails>(Assert.IsType<BadRequestObjectResult>(result.Result).Value);
        Assert.Equal([ModerationErrorCodes.MessageTextRequired], problem.Errors.Keys);
        Assert.Empty(LoggedLevels());
    }

    [Fact]
    public async Task Mark_read_returns_404_logged_at_information_for_a_user_without_a_conversation()
    {
        adminThreadService.MarkReadAsAdminAsync(true, targetId, Arg.Any<DateTime>(), Arg.Any<CancellationToken>())
            .Returns(AdminThreadReadResult.Failure([Error(ModerationErrorCodes.AdminThreadNotFound)]));
        AdminUsersController controller = CreateController(AuthenticatedAdmin(adminId));

        ActionResult<SightingThreadReadModel> result = await controller.MarkRead(targetId, new SightingThreadReadRequestModel { SeenAt = DateTimeOffset.UtcNow }, cancellationToken);

        Assert.IsType<NotFoundResult>(result.Result);
        Assert.Equal([LogLevel.Information], LoggedLevels());
    }

    [Fact]
    public async Task Ban_returns_400_without_a_log_for_a_blank_reason_and_is_not_cached()
    {
        userModerationService.BanAsync(adminId, true, targetId, null, " ", Arg.Any<CancellationToken>())
            .Returns(UserBanResult.Failure([Error(ModerationErrorCodes.BanReasonRequired)]));
        AdminUsersController controller = CreateController(AuthenticatedAdmin(adminId));

        ActionResult<UserBanStateModel> result = await controller.Ban(targetId, new BanUserRequestModel { Reason = " " }, cancellationToken);

        ValidationProblemDetails problem = Assert.IsType<ValidationProblemDetails>(Assert.IsType<BadRequestObjectResult>(result.Result).Value);
        Assert.Equal([ModerationErrorCodes.BanReasonRequired], problem.Errors.Keys);
        Assert.Empty(LoggedLevels());
        Assert.Equal("private, no-store", controller.Response.Headers.CacheControl.ToString());
    }

    [Fact]
    public async Task Ban_returns_404_logged_at_information_for_an_unknown_user()
    {
        userModerationService.BanAsync(adminId, true, targetId, null, "Spam", Arg.Any<CancellationToken>())
            .Returns(UserBanResult.Failure([Error(ModerationErrorCodes.UserNotFound)]));
        AdminUsersController controller = CreateController(AuthenticatedAdmin(adminId));

        ActionResult<UserBanStateModel> result = await controller.Ban(targetId, new BanUserRequestModel { Reason = "Spam" }, cancellationToken);

        Assert.IsType<NotFoundResult>(result.Result);
        Assert.Equal([LogLevel.Information], LoggedLevels());
    }

    [Fact]
    public async Task Ban_returns_401_for_a_missing_name_identifier_claim_without_calling_the_service()
    {
        AdminUsersController controller = CreateController(new ClaimsPrincipal(new ClaimsIdentity()));

        ActionResult<UserBanStateModel> result = await controller.Ban(targetId, new BanUserRequestModel { Reason = "Spam" }, cancellationToken);

        Assert.IsType<UnauthorizedResult>(result.Result);
        await userModerationService.DidNotReceive().BanAsync(Arg.Any<Guid>(), Arg.Any<bool>(), Arg.Any<Guid>(), Arg.Any<DateTime?>(), Arg.Any<string>(), Arg.Any<CancellationToken>());
    }

    private static ModerationError Error(string code)
    {
        return new(code, code);
    }

    private static AdminMessageRequestModel Message(string text, bool isWarning = false)
    {
        return new AdminMessageRequestModel { Text = text, IsWarning = isWarning };
    }

    private List<LogLevel> LoggedLevels()
    {
        return logger.ReceivedCalls()
            .Where(call => call.GetMethodInfo().Name == nameof(ILogger.Log))
            .Select(call => (LogLevel)call.GetArguments()[0]!)
            .ToList();
    }

    private AdminUsersController CreateController(ClaimsPrincipal user)
    {
        ProblemDetailsFactory problemDetailsFactory = Substitute.For<ProblemDetailsFactory>();
        problemDetailsFactory
            .CreateValidationProblemDetails(
                Arg.Any<HttpContext>(),
                Arg.Any<ModelStateDictionary>(),
                Arg.Any<int?>(),
                Arg.Any<string?>(),
                Arg.Any<string?>(),
                Arg.Any<string?>(),
                Arg.Any<string?>())
            .Returns(call => new ValidationProblemDetails(call.Arg<ModelStateDictionary>()) { Status = StatusCodes.Status400BadRequest });
        UserBanStateViewModelCreator userBanStateViewModelCreator = new();

        return new(
            userModerationService,
            userBanStateViewModelCreator,
            adminThreadService,
            new AdminThreadViewModelCreator(),
            new AdminUserViewModelCreator(userBanStateViewModelCreator),
            logger)
        {
            ControllerContext = new ControllerContext { HttpContext = new DefaultHttpContext { User = user } },
            ProblemDetailsFactory = problemDetailsFactory
        };
    }

    private static ClaimsPrincipal AuthenticatedAdmin(Guid id)
    {
        return new(new ClaimsIdentity([new Claim(ClaimTypes.NameIdentifier, id.ToString()), new Claim(ClaimTypes.Role, RoleNames.Admin)], "Bearer"));
    }

    private static ClaimsPrincipal Authenticated(Guid id)
    {
        return new(new ClaimsIdentity([new Claim(ClaimTypes.NameIdentifier, id.ToString())], "Bearer"));
    }
}
