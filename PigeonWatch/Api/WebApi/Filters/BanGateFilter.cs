using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Filters;
using Microsoft.AspNetCore.Mvc.Infrastructure;
using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.Logging;
using PigeonWatch.BusinessLogic.Services;
using PigeonWatch.BusinessObjects;

namespace PigeonWatch.WebApi.Filters;

public class BanGateFilter(
    IUserModerationService userModerationService,
    ProblemDetailsFactory problemDetailsFactory,
    ILogger<BanGateFilter> logger) : IAsyncAuthorizationFilter
{
    public const int FilterOrder = 1;

    public async Task OnAuthorizationAsync(AuthorizationFilterContext context)
    {
        if (context.Result is not null || context.ActionDescriptor.EndpointMetadata.OfType<IAllowAnonymous>().Any())
            return;

        HttpContext httpContext = context.HttpContext;

        if (!Guid.TryParse(httpContext.User.FindFirstValue(ClaimTypes.NameIdentifier), out Guid userId))
            return;

        bool banned = await userModerationService.IsBannedAsync(userId, httpContext.RequestAborted);

        if (!banned)
            return;

        string route = (httpContext.GetEndpoint() as RouteEndpoint)?.RoutePattern.RawText ?? "unmatched";
        logger.LogWarning("Request rejected because the user is banned on {Route}", route);

        ProblemDetails problem = problemDetailsFactory.CreateProblemDetails(
            httpContext,
            StatusCodes.Status401Unauthorized,
            detail: ModerationErrorCodes.AccountBanned);
        context.Result = new ObjectResult(problem)
        {
            StatusCode = StatusCodes.Status401Unauthorized,
            ContentTypes = { "application/problem+json", "application/problem+xml" }
        };
    }
}
