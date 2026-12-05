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

public class AdminThreadControllerTests
{
    private readonly IAdminThreadService adminThreadService = Substitute.For<IAdminThreadService>();
    private readonly ILogger<AdminThreadController> logger = Substitute.For<ILogger<AdminThreadController>>();
    private readonly CancellationToken cancellationToken = TestContext.Current.CancellationToken;
    private readonly Guid userId = Guid.NewGuid();

    [Fact]
    public async Task Get_returns_404_logged_at_debug_when_no_admin_has_written_and_is_not_cached()
    {
        adminThreadService.GetThreadAsync(userId, Arg.Any<CancellationToken>())
            .Returns(AdminThreadResult.Failure([Error(ModerationErrorCodes.AdminThreadNotFound)]));
        AdminThreadController controller = CreateController(Authenticated(userId));

        ActionResult<AdminThreadModel> result = await controller.Get(cancellationToken);

        Assert.IsType<NotFoundResult>(result.Result);
        Assert.Equal([LogLevel.Debug], LoggedLevels());
        Assert.Equal("private, no-store", controller.Response.Headers.CacheControl.ToString());
    }

    [Fact]
    public async Task Reply_returns_404_logged_at_information_without_a_conversation()
    {
        adminThreadService.ReplyAsync(userId, "Hello", Arg.Any<CancellationToken>())
            .Returns(AdminMessageResult.Failure([Error(ModerationErrorCodes.AdminThreadNotFound)]));
        AdminThreadController controller = CreateController(Authenticated(userId));

        ActionResult<AdminMessageModel> result = await controller.Reply(new AdminMessageRequestModel { Text = "Hello" }, cancellationToken);

        Assert.IsType<NotFoundResult>(result.Result);
        Assert.Equal([LogLevel.Information], LoggedLevels());
    }

    [Fact]
    public async Task Reply_returns_400_without_a_log_for_blank_text()
    {
        adminThreadService.ReplyAsync(userId, " ", Arg.Any<CancellationToken>())
            .Returns(AdminMessageResult.Failure([Error(ModerationErrorCodes.MessageTextRequired)]));
        AdminThreadController controller = CreateController(Authenticated(userId));

        ActionResult<AdminMessageModel> result = await controller.Reply(new AdminMessageRequestModel { Text = " " }, cancellationToken);

        ValidationProblemDetails problem = Assert.IsType<ValidationProblemDetails>(Assert.IsType<BadRequestObjectResult>(result.Result).Value);
        Assert.Equal([ModerationErrorCodes.MessageTextRequired], problem.Errors.Keys);
        Assert.Empty(LoggedLevels());
    }

    [Fact]
    public async Task Acknowledge_returns_404_logged_at_information_for_a_message_that_is_not_the_callers()
    {
        Guid messageId = Guid.NewGuid();
        adminThreadService.AcknowledgeAsync(userId, messageId, Arg.Any<CancellationToken>())
            .Returns(AdminMessageResult.Failure([Error(ModerationErrorCodes.MessageNotFound)]));
        AdminThreadController controller = CreateController(Authenticated(userId));

        ActionResult<AdminMessageModel> result = await controller.Acknowledge(messageId, cancellationToken);

        Assert.IsType<NotFoundResult>(result.Result);
        Assert.Equal([LogLevel.Information], LoggedLevels());
    }

    [Fact]
    public async Task Acknowledge_returns_400_logged_at_warning_for_a_plain_message()
    {
        Guid messageId = Guid.NewGuid();
        adminThreadService.AcknowledgeAsync(userId, messageId, Arg.Any<CancellationToken>())
            .Returns(AdminMessageResult.Failure([Error(ModerationErrorCodes.NotAWarning)]));
        AdminThreadController controller = CreateController(Authenticated(userId));

        ActionResult<AdminMessageModel> result = await controller.Acknowledge(messageId, cancellationToken);

        ValidationProblemDetails problem = Assert.IsType<ValidationProblemDetails>(Assert.IsType<BadRequestObjectResult>(result.Result).Value);
        Assert.Equal([ModerationErrorCodes.NotAWarning], problem.Errors.Keys);
        Assert.Equal([LogLevel.Warning], LoggedLevels());
    }

    [Fact]
    public async Task Get_returns_401_for_a_missing_name_identifier_claim_without_calling_the_service()
    {
        AdminThreadController controller = CreateController(new ClaimsPrincipal(new ClaimsIdentity()));

        ActionResult<AdminThreadModel> result = await controller.Get(cancellationToken);

        Assert.IsType<UnauthorizedResult>(result.Result);
        await adminThreadService.DidNotReceive().GetThreadAsync(Arg.Any<Guid>(), Arg.Any<CancellationToken>());
    }

    private static ModerationError Error(string code)
    {
        return new(code, code);
    }

    private List<LogLevel> LoggedLevels()
    {
        return logger.ReceivedCalls()
            .Where(call => call.GetMethodInfo().Name == nameof(ILogger.Log))
            .Select(call => (LogLevel)call.GetArguments()[0]!)
            .ToList();
    }

    private AdminThreadController CreateController(ClaimsPrincipal user)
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

        return new(adminThreadService, new AdminThreadViewModelCreator(), logger)
        {
            ControllerContext = new ControllerContext { HttpContext = new DefaultHttpContext { User = user } },
            ProblemDetailsFactory = problemDetailsFactory
        };
    }

    private static ClaimsPrincipal Authenticated(Guid id)
    {
        return new(new ClaimsIdentity([new Claim(ClaimTypes.NameIdentifier, id.ToString())], "Bearer"));
    }
}
