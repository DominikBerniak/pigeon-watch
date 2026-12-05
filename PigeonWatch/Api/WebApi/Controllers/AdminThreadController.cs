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
[Route("admin-thread")]
[Authorize]
public class AdminThreadController(
    IAdminThreadService adminThreadService,
    IAdminThreadViewModelCreator adminThreadViewModelCreator,
    ILogger<AdminThreadController> logger) : FailureLoggingControllerBase(logger)
{
    private const string noStoreCacheControl = "private, no-store";

    private static readonly HashSet<string> loggedErrorCodes =
    [
        ModerationErrorCodes.NotAWarning,
        ModerationErrorCodes.InvalidPage
    ];

    [HttpGet]
    public async Task<ActionResult<AdminThreadModel>> Get(CancellationToken cancellationToken)
    {
        Response.Headers.CacheControl = noStoreCacheControl;

        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out Guid userId))
            return UnauthorizedForInvalidIdentity();

        AdminThreadResult result = await adminThreadService.GetThreadAsync(userId, cancellationToken);

        if (!result.Succeeded || result.Thread is null)
        {
            if (result.Errors.Any(error => error.Code == ModerationErrorCodes.AdminThreadNotFound))
                return NotFoundForMissingOwnAdminThread();

            return GetFailure<AdminThreadModel>(null, result.Errors);
        }

        return Ok(adminThreadViewModelCreator.CreateThread(result.Thread));
    }

    [HttpGet("messages")]
    public async Task<ActionResult<AdminMessagePageModel>> ListMessages([FromQuery] int? page, CancellationToken cancellationToken)
    {
        Response.Headers.CacheControl = noStoreCacheControl;

        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out Guid userId))
            return UnauthorizedForInvalidIdentity();

        AdminMessagePageResult result = await adminThreadService.ListMessagesAsync(userId, page ?? 1, cancellationToken);

        if (!result.Succeeded)
            return GetFailure<AdminMessagePageModel>(null, result.Errors);

        return Ok(adminThreadViewModelCreator.CreateMessagePage(result.Page));
    }

    [HttpPost("messages")]
    public async Task<ActionResult<AdminMessageModel>> Reply([FromBody] AdminMessageRequestModel request, CancellationToken cancellationToken)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out Guid userId))
            return UnauthorizedForInvalidIdentity();

        AdminMessageResult result = await adminThreadService.ReplyAsync(userId, request.Text, cancellationToken);

        if (!result.Succeeded || result.Message is null)
            return GetFailure<AdminMessageModel>(null, result.Errors);

        return CreatedAtAction(nameof(ListMessages), null, adminThreadViewModelCreator.CreateMessage(result.Message));
    }

    [HttpPut("read")]
    public async Task<ActionResult<SightingThreadReadModel>> MarkRead([FromBody] SightingThreadReadRequestModel request, CancellationToken cancellationToken)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out Guid userId))
            return UnauthorizedForInvalidIdentity();

        AdminThreadReadResult result = await adminThreadService.MarkReadAsync(userId, request.SeenAt!.Value.UtcDateTime, cancellationToken);

        if (!result.Succeeded)
            return GetFailure<SightingThreadReadModel>(null, result.Errors);

        return NoContent();
    }

    [HttpPost("messages/{messageId:guid}/acknowledge")]
    public async Task<ActionResult<AdminMessageModel>> Acknowledge(Guid messageId, CancellationToken cancellationToken)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out Guid userId))
            return UnauthorizedForInvalidIdentity();

        AdminMessageResult result = await adminThreadService.AcknowledgeAsync(userId, messageId, cancellationToken);

        if (!result.Succeeded || result.Message is null)
            return GetFailure<AdminMessageModel>(messageId, result.Errors);

        return Ok(adminThreadViewModelCreator.CreateMessage(result.Message));
    }

    private ActionResult<TResponseModel> GetFailure<TResponseModel>(Guid? messageId, IReadOnlyList<ModerationError> errors)
    {
        HashSet<string> codes = errors.Select(error => error.Code).ToHashSet();

        if (codes.Contains(ModerationErrorCodes.AdminThreadNotFound))
            return NotFoundForOwnAdminThread();

        if (codes.Contains(ModerationErrorCodes.MessageNotFound))
            return NotFoundForAdminMessage(messageId ?? Guid.Empty);

        foreach (ModerationError error in errors.Where(error => loggedErrorCodes.Contains(error.Code)))
            LogInvalidInput(error.Code);

        return GetValidationProblem<TResponseModel>(errors.Select(error => (error.Code, error.Description)));
    }
}
