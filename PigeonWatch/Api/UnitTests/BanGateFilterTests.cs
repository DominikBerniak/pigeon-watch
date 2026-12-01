using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Abstractions;
using Microsoft.AspNetCore.Mvc.Filters;
using Microsoft.AspNetCore.Mvc.Infrastructure;
using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.Logging;
using NSubstitute;
using PigeonWatch.BusinessLogic.Services;
using PigeonWatch.BusinessObjects;
using PigeonWatch.WebApi.Filters;

namespace PigeonWatch.UnitTests;

public class BanGateFilterTests
{
    private readonly IUserModerationService userModerationService = Substitute.For<IUserModerationService>();
    private readonly ProblemDetailsFactory problemDetailsFactory = Substitute.For<ProblemDetailsFactory>();
    private readonly ILogger<BanGateFilter> logger = Substitute.For<ILogger<BanGateFilter>>();

    public BanGateFilterTests()
    {
        problemDetailsFactory
            .CreateProblemDetails(
                Arg.Any<HttpContext>(),
                Arg.Any<int?>(),
                Arg.Any<string?>(),
                Arg.Any<string?>(),
                Arg.Any<string?>(),
                Arg.Any<string?>())
            .Returns(call => new ProblemDetails { Status = call.ArgAt<int?>(1), Detail = call.ArgAt<string?>(4) });
    }

    [Fact]
    public async Task Anonymous_request_passes_without_a_ban_lookup()
    {
        AuthorizationFilterContext context = CreateContext(new ClaimsPrincipal(new ClaimsIdentity()));

        await CreateFilter().OnAuthorizationAsync(context);

        Assert.Null(context.Result);
        await userModerationService.DidNotReceive().IsBannedAsync(Arg.Any<Guid>(), Arg.Any<CancellationToken>());
        Assert.Empty(LogCalls());
    }

    [Fact]
    public async Task Request_with_a_malformed_user_identifier_passes_without_a_ban_lookup()
    {
        AuthorizationFilterContext context = CreateContext(new ClaimsPrincipal(new ClaimsIdentity([new Claim(ClaimTypes.NameIdentifier, "not-a-guid")], "Bearer")));

        await CreateFilter().OnAuthorizationAsync(context);

        Assert.Null(context.Result);
        await userModerationService.DidNotReceive().IsBannedAsync(Arg.Any<Guid>(), Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task Allow_anonymous_action_passes_without_a_ban_lookup()
    {
        Guid userId = Guid.NewGuid();
        userModerationService.IsBannedAsync(userId, Arg.Any<CancellationToken>()).Returns(true);
        AuthorizationFilterContext context = CreateContext(Authenticated(userId), new AllowAnonymousAttribute());

        await CreateFilter().OnAuthorizationAsync(context);

        Assert.Null(context.Result);
        await userModerationService.DidNotReceive().IsBannedAsync(Arg.Any<Guid>(), Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task User_without_an_active_ban_passes()
    {
        Guid userId = Guid.NewGuid();
        userModerationService.IsBannedAsync(userId, Arg.Any<CancellationToken>()).Returns(false);
        AuthorizationFilterContext context = CreateContext(Authenticated(userId));

        await CreateFilter().OnAuthorizationAsync(context);

        Assert.Null(context.Result);
        await userModerationService.Received(1).IsBannedAsync(userId, Arg.Any<CancellationToken>());
        Assert.Empty(LogCalls());
    }

    [Fact]
    public async Task Banned_user_gets_a_401_problem_keyed_account_banned_and_a_warning()
    {
        Guid userId = Guid.NewGuid();
        userModerationService.IsBannedAsync(userId, Arg.Any<CancellationToken>()).Returns(true);
        AuthorizationFilterContext context = CreateContext(Authenticated(userId));

        await CreateFilter().OnAuthorizationAsync(context);

        ObjectResult result = Assert.IsType<ObjectResult>(context.Result);
        ProblemDetails problem = Assert.IsType<ProblemDetails>(result.Value);
        Assert.Equal(StatusCodes.Status401Unauthorized, result.StatusCode);
        Assert.Equal(StatusCodes.Status401Unauthorized, problem.Status);
        Assert.Equal(ModerationErrorCodes.AccountBanned, problem.Detail);
        (LogLevel Level, string Message) call = Assert.Single(LogCalls());
        Assert.Equal(LogLevel.Warning, call.Level);
        Assert.Equal("Request rejected because the user is banned on {Route}", call.Message);
    }

    [Fact]
    public async Task Request_already_refused_by_an_earlier_filter_is_left_alone()
    {
        Guid userId = Guid.NewGuid();
        userModerationService.IsBannedAsync(userId, Arg.Any<CancellationToken>()).Returns(true);
        AuthorizationFilterContext context = CreateContext(Authenticated(userId));
        UnauthorizedResult earlier = new();
        context.Result = earlier;

        await CreateFilter().OnAuthorizationAsync(context);

        Assert.Same(earlier, context.Result);
        await userModerationService.DidNotReceive().IsBannedAsync(Arg.Any<Guid>(), Arg.Any<CancellationToken>());
    }

    private static ClaimsPrincipal Authenticated(Guid userId)
    {
        return new(new ClaimsIdentity([new Claim(ClaimTypes.NameIdentifier, userId.ToString())], "Bearer"));
    }

    private static AuthorizationFilterContext CreateContext(ClaimsPrincipal user, params object[] endpointMetadata)
    {
        DefaultHttpContext httpContext = new() { User = user };
        ActionDescriptor actionDescriptor = new() { EndpointMetadata = endpointMetadata.ToList() };
        ActionContext actionContext = new(httpContext, new RouteData(), actionDescriptor);

        return new AuthorizationFilterContext(actionContext, []);
    }

    private BanGateFilter CreateFilter()
    {
        return new BanGateFilter(userModerationService, problemDetailsFactory, logger);
    }

    private List<(LogLevel Level, string Message)> LogCalls()
    {
        List<(LogLevel Level, string Message)> calls = logger.ReceivedCalls()
            .Where(call => call.GetMethodInfo().Name == nameof(ILogger.Log))
            .Select(call =>
            {
                object?[] arguments = call.GetArguments();
                IEnumerable<KeyValuePair<string, object?>> state = (IEnumerable<KeyValuePair<string, object?>>)arguments[2]!;
                string message = state.First(pair => pair.Key == "{OriginalFormat}").Value?.ToString() ?? string.Empty;

                return ((LogLevel)arguments[0]!, message);
            })
            .ToList();

        return calls;
    }
}
