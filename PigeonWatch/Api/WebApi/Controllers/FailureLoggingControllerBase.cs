using System.Globalization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.Logging;

namespace PigeonWatch.WebApi.Controllers;

public abstract class FailureLoggingControllerBase(ILogger logger) : ControllerBase
{
    private const string retryAfterSecondsExtension = "retryAfterSeconds";

    protected UnauthorizedResult UnauthorizedForInvalidIdentity()
    {
        logger.LogWarning("Authenticated request has a missing or malformed user identifier on {Route}", GetRoute());

        return Unauthorized();
    }

    protected UnauthorizedResult UnauthorizedForMissingUser()
    {
        logger.LogWarning("Authenticated user no longer exists on {Route}", GetRoute());

        return Unauthorized();
    }

    protected void LogInvalidInput(string errorCode)
    {
        logger.LogWarning("Request rejected with {ErrorCode} on {Route}", errorCode, GetRoute());
    }

    protected NotFoundResult NotFoundForSighting(Guid sightingId)
    {
        logger.LogInformation("Sighting {SightingId} was not found", sightingId);

        return NotFound();
    }

    protected NotFoundResult NotFoundForComment(Guid sightingId, Guid commentId)
    {
        logger.LogInformation("Comment {CommentId} of sighting {SightingId} was not found", commentId, sightingId);

        return NotFound();
    }

    protected NotFoundResult NotFoundForThread(Guid sightingId, Guid threadId)
    {
        logger.LogInformation("Thread {ThreadId} of sighting {SightingId} was not found", threadId, sightingId);

        return NotFound();
    }

    protected NotFoundResult NotFoundForUser(Guid userId)
    {
        logger.LogInformation("User {TargetUserId} was not found", userId);

        return NotFound();
    }

    protected NotFoundResult NotFoundForOwnAdminThread()
    {
        logger.LogInformation("The admin conversation of the current user was not found");

        return NotFound();
    }

    protected NotFoundResult NotFoundForMissingOwnAdminThread()
    {
        logger.LogDebug("The current user has no admin conversation yet");

        return NotFound();
    }

    protected NotFoundResult NotFoundForAdminThread(Guid userId)
    {
        logger.LogInformation("The admin conversation of user {TargetUserId} was not found", userId);

        return NotFound();
    }

    protected NotFoundResult NotFoundForAdminMessage(Guid messageId)
    {
        logger.LogInformation("Admin conversation message {MessageId} was not found", messageId);

        return NotFound();
    }

    protected StatusCodeResult ForbiddenForNonAuthor()
    {
        logger.LogWarning("Request rejected because the current user is not the author on {Route}", GetRoute());

        return StatusCode(StatusCodes.Status403Forbidden);
    }

    protected StatusCodeResult ForbiddenForNonOwner()
    {
        logger.LogWarning("Request rejected because the current user is not the owner on {Route}", GetRoute());

        return StatusCode(StatusCodes.Status403Forbidden);
    }

    protected StatusCodeResult ForbiddenForNonAdmin()
    {
        logger.LogWarning("Request rejected because the current user is not an admin on {Route}", GetRoute());

        return StatusCode(StatusCodes.Status403Forbidden);
    }

    protected ActionResult<TResponseModel> GetValidationProblem<TResponseModel>(IEnumerable<(string Code, string Description)> errors, int? retryAfterSeconds = null)
    {
        foreach ((string code, string description) in errors)
            ModelState.AddModelError(code, description);

        ActionResult problem = ValidationProblem(ModelState);

        if (retryAfterSeconds is int seconds && problem is ObjectResult { Value: ProblemDetails details })
        {
            details.Extensions[retryAfterSecondsExtension] = seconds;
            Response.Headers.RetryAfter = seconds.ToString(CultureInfo.InvariantCulture);
        }

        return problem;
    }

    private string GetRoute()
    {
        string route = (HttpContext.GetEndpoint() as RouteEndpoint)?.RoutePattern.RawText ?? "unmatched";

        return route;
    }
}
