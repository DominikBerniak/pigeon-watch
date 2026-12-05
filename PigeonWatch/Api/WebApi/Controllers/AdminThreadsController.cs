using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Logging;
using PigeonWatch.BusinessLogic.Services;
using PigeonWatch.BusinessObjects;
using PigeonWatch.WebApi.Models;
using PigeonWatch.WebApi.ViewModelCreators;

namespace PigeonWatch.WebApi.Controllers;

[ApiController]
[Route("admin/threads")]
[Authorize]
public class AdminThreadsController(
    IAdminThreadService adminThreadService,
    IAdminThreadViewModelCreator adminThreadViewModelCreator,
    ILogger<AdminThreadsController> logger) : FailureLoggingControllerBase(logger)
{
    private const string noStoreCacheControl = "private, no-store";

    private static readonly HashSet<string> loggedErrorCodes =
    [
        ModerationErrorCodes.InvalidPage
    ];

    [HttpGet]
    public async Task<ActionResult<AdminThreadPageModel>> List([FromQuery] int? page, CancellationToken cancellationToken)
    {
        Response.Headers.CacheControl = noStoreCacheControl;

        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out Guid adminId))
            return UnauthorizedForInvalidIdentity();

        AdminThreadPageResult result = await adminThreadService.ListForAdminsAsync(adminId, User.IsInRole(RoleNames.Admin), page ?? 1, cancellationToken);

        if (!result.Succeeded)
            return GetFailure<AdminThreadPageModel>(result.Errors);

        return Ok(adminThreadViewModelCreator.CreateThreadPage(result.Page));
    }

    private ActionResult<TResponseModel> GetFailure<TResponseModel>(IReadOnlyList<ModerationError> errors)
    {
        if (errors.Any(error => error.Code == ModerationErrorCodes.NotAdmin))
            return ForbiddenForNonAdmin();

        foreach (ModerationError error in errors.Where(error => loggedErrorCodes.Contains(error.Code)))
            LogInvalidInput(error.Code);

        return GetValidationProblem<TResponseModel>(errors.Select(error => (error.Code, error.Description)));
    }
}
