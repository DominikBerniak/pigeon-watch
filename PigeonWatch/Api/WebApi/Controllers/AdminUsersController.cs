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
    IAdminThreadService adminThreadService,
    IAdminThreadViewModelCreator adminThreadViewModelCreator,
    IAdminUserViewModelCreator adminUserViewModelCreator,
    ILogger<AdminUsersController> logger) : FailureLoggingControllerBase(logger)
{
    private const string noStoreCacheControl = "private, no-store";

    private static readonly HashSet<string> loggedErrorCodes =
    [
        ModerationErrorCodes.CannotModerateAdmin,
        ModerationErrorCodes.CannotModerateSelf,
        ModerationErrorCodes.InvalidPage,
        ModerationErrorCodes.InvalidPageSize
    ];

    [HttpGet]
    public async Task<ActionResult<AdminUserPageModel>> Search([FromQuery] string? query, [FromQuery] int? page, [FromQuery] int? pageSize, CancellationToken cancellationToken)
    {
        Response.Headers.CacheControl = noStoreCacheControl;

        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out Guid _))
            return UnauthorizedForInvalidIdentity();

        AdminUserPageResult result = await userModerationService.SearchUsersAsync(User.IsInRole(RoleNames.Admin), query, page ?? 1, pageSize ?? ModerationRules.UserDefaultPageSize, cancellationToken);

        if (!result.Succeeded)
            return GetFailure<AdminUserPageModel>(Guid.Empty, result.Errors);

        return Ok(adminUserViewModelCreator.CreatePage(result.Page));
    }

    [HttpGet("{userId:guid}")]
    public async Task<ActionResult<AdminUserModel>> Get(Guid userId, CancellationToken cancellationToken)
    {
        Response.Headers.CacheControl = noStoreCacheControl;

        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out Guid _))
            return UnauthorizedForInvalidIdentity();

        AdminUserDetailResult result = await userModerationService.GetUserAsync(User.IsInRole(RoleNames.Admin), userId, cancellationToken);

        if (!result.Succeeded || result.User is null)
            return GetFailure<AdminUserModel>(userId, result.Errors);

        return Ok(adminUserViewModelCreator.CreateUser(result.User));
    }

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

    [HttpGet("{userId:guid}/messages")]
    public async Task<ActionResult<AdminMessagePageModel>> ListMessages(Guid userId, [FromQuery] int? page, CancellationToken cancellationToken)
    {
        Response.Headers.CacheControl = noStoreCacheControl;

        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out Guid _))
            return UnauthorizedForInvalidIdentity();

        AdminMessagePageResult result = await adminThreadService.ListForAdminAsync(User.IsInRole(RoleNames.Admin), userId, page ?? 1, cancellationToken);

        if (!result.Succeeded)
            return GetFailure<AdminMessagePageModel>(userId, result.Errors);

        return Ok(adminThreadViewModelCreator.CreateMessagePage(result.Page));
    }

    [HttpPost("{userId:guid}/messages")]
    public async Task<ActionResult<AdminMessageModel>> PostMessage(Guid userId, [FromBody] AdminMessageRequestModel request, CancellationToken cancellationToken)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out Guid adminId))
            return UnauthorizedForInvalidIdentity();

        AdminMessageResult result = await adminThreadService.PostAsAdminAsync(
            adminId,
            User.IsInRole(RoleNames.Admin),
            userId,
            request.Text,
            request.IsWarning,
            cancellationToken);

        if (!result.Succeeded || result.Message is null)
            return GetFailure<AdminMessageModel>(userId, result.Errors);

        return CreatedAtAction(nameof(ListMessages), new { userId }, adminThreadViewModelCreator.CreateMessage(result.Message));
    }

    [HttpPut("{userId:guid}/read")]
    public async Task<ActionResult<SightingThreadReadModel>> MarkRead(Guid userId, [FromBody] SightingThreadReadRequestModel request, CancellationToken cancellationToken)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out Guid _))
            return UnauthorizedForInvalidIdentity();

        AdminThreadReadResult result = await adminThreadService.MarkReadAsAdminAsync(User.IsInRole(RoleNames.Admin), userId, request.SeenAt!.Value.UtcDateTime, cancellationToken);

        if (!result.Succeeded)
            return GetFailure<SightingThreadReadModel>(userId, result.Errors);

        return NoContent();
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

    private ActionResult<TResponseModel> GetFailure<TResponseModel>(Guid userId, IReadOnlyList<ModerationError> errors)
    {
        HashSet<string> codes = errors.Select(error => error.Code).ToHashSet();

        if (codes.Contains(ModerationErrorCodes.NotAdmin))
            return ForbiddenForNonAdmin();

        if (codes.Contains(ModerationErrorCodes.UserNotFound))
            return NotFoundForUser(userId);

        if (codes.Contains(ModerationErrorCodes.AdminThreadNotFound))
            return NotFoundForAdminThread(userId);

        if (codes.Contains(ModerationErrorCodes.SenderNotFound))
            return UnauthorizedForMissingUser();

        foreach (ModerationError error in errors.Where(error => loggedErrorCodes.Contains(error.Code)))
            LogInvalidInput(error.Code);

        return GetValidationProblem<TResponseModel>(errors.Select(error => (error.Code, error.Description)));
    }
}
