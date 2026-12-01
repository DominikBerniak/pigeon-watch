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
[Route("admin/users")]
[Authorize]
public class AdminUsersController(
    IUserModerationService userModerationService,
    IUserBanStateViewModelCreator userBanStateViewModelCreator,
    ILogger<AdminUsersController> logger) : FailureLoggingControllerBase(logger)
{
    private const string noStoreCacheControl = "private, no-store";

    private static readonly HashSet<string> loggedErrorCodes =
    [
        ModerationErrorCodes.CannotModerateAdmin,
        ModerationErrorCodes.CannotModerateSelf
    ];

    [HttpPost("{userId:guid}/ban")]
    public async Task<ActionResult<UserBanStateModel>> Ban(Guid userId, [FromBody] BanUserRequestModel request, CancellationToken cancellationToken)
    {
        Response.Headers.CacheControl = noStoreCacheControl;

        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out Guid adminId))
            return UnauthorizedForInvalidIdentity();

        UserBanResult result = await userModerationService.BanAsync(
            adminId,
            User.IsInRole(RoleNames.Admin),
            userId,
            request.EndsAt?.UtcDateTime,
            request.Reason,
            cancellationToken);

        return GetBanStateResponse(userId, result);
    }

    [HttpPost("{userId:guid}/unban")]
    public async Task<ActionResult<UserBanStateModel>> Unban(Guid userId, CancellationToken cancellationToken)
    {
        Response.Headers.CacheControl = noStoreCacheControl;

        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out Guid adminId))
            return UnauthorizedForInvalidIdentity();

        UserBanResult result = await userModerationService.UnbanAsync(adminId, User.IsInRole(RoleNames.Admin), userId, cancellationToken);

        return GetBanStateResponse(userId, result);
    }

    private ActionResult<UserBanStateModel> GetBanStateResponse(Guid userId, UserBanResult result)
    {
        HashSet<string> codes = result.Errors.Select(error => error.Code).ToHashSet();

        if (codes.Contains(ModerationErrorCodes.NotAdmin))
            return ForbiddenForNonAdmin();

        if (codes.Contains(ModerationErrorCodes.UserNotFound))
            return NotFoundForUser(userId);

        if (!result.Succeeded)
        {
            foreach (ModerationError error in result.Errors.Where(error => loggedErrorCodes.Contains(error.Code)))
                LogInvalidInput(error.Code);

            return GetValidationProblem<UserBanStateModel>(result.Errors.Select(error => (error.Code, error.Description)));
        }

        return Ok(userBanStateViewModelCreator.Create(result.ActiveBan));
    }
}
