using PigeonWatch.BusinessObjects;
using PigeonWatch.Data.Repositories;

namespace PigeonWatch.BusinessLogic.Services;

public class AdminThreadService(
    IAdminThreadRepository adminThreadRepository,
    IUserModerationRepository userModerationRepository,
    TimeProvider timeProvider) : IAdminThreadService
{
    public async Task<AdminMessageResult> PostAsAdminAsync(Guid adminId, bool isAdmin, Guid targetId, string text, bool isWarning, CancellationToken cancellationToken = default)
    {
        if (!isAdmin)
            return AdminMessageResult.Failure([NotAdminError()]);

        string trimmed = text.Trim();
        ModerationError? invalidText = ValidateText(trimmed);

        if (invalidText is not null)
            return AdminMessageResult.Failure([invalidText]);

        ModerationTarget? target = await userModerationRepository.GetTargetAsync(targetId, cancellationToken);

        if (target is null)
            return AdminMessageResult.Failure([UserNotFoundError()]);

        if (target.Id == adminId)
            return AdminMessageResult.Failure([new ModerationError(ModerationErrorCodes.CannotModerateSelf, "An admin cannot message their own account.")]);

        if (isWarning && target.IsAdmin)
            return AdminMessageResult.Failure([new ModerationError(ModerationErrorCodes.CannotModerateAdmin, "An admin account cannot be warned.")]);

        AdminMessage? message = await adminThreadRepository.PostAsAdminAsync(targetId, adminId, trimmed, isWarning, timeProvider.GetUtcNow().UtcDateTime, cancellationToken);

        if (message is null)
            return AdminMessageResult.Failure([SenderNotFoundError()]);

        return AdminMessageResult.Success(message);
    }

    public async Task<AdminMessagePageResult> ListForAdminAsync(bool isAdmin, Guid targetId, int page, CancellationToken cancellationToken = default)
    {
        if (!isAdmin)
            return AdminMessagePageResult.Failure([NotAdminError()]);

        ModerationError? invalidPage = ValidatePage(page);

        if (invalidPage is not null)
            return AdminMessagePageResult.Failure([invalidPage]);

        ModerationTarget? target = await userModerationRepository.GetTargetAsync(targetId, cancellationToken);

        if (target is null)
            return AdminMessagePageResult.Failure([UserNotFoundError()]);

        AdminMessagePage? messages = await adminThreadRepository.ListMessagesAsync(targetId, page, AdminMessageRules.PageSize, cancellationToken);

        return AdminMessagePageResult.Success(messages ?? new AdminMessagePage([], 0));
    }

    public async Task<AdminThreadReadResult> MarkReadAsAdminAsync(bool isAdmin, Guid targetId, DateTime seenAt, CancellationToken cancellationToken = default)
    {
        if (!isAdmin)
            return AdminThreadReadResult.Failure([NotAdminError()]);

        ModerationTarget? target = await userModerationRepository.GetTargetAsync(targetId, cancellationToken);

        if (target is null)
            return AdminThreadReadResult.Failure([UserNotFoundError()]);

        bool marked = await adminThreadRepository.MarkAdminReadAsync(targetId, seenAt, timeProvider.GetUtcNow().UtcDateTime, cancellationToken);

        if (!marked)
            return AdminThreadReadResult.Failure([AdminThreadNotFoundError()]);

        return AdminThreadReadResult.Success();
    }

    public async Task<AdminThreadResult> GetThreadAsync(Guid userId, CancellationToken cancellationToken = default)
    {
        AdminThread? thread = await adminThreadRepository.GetThreadForUserAsync(userId, cancellationToken);

        if (thread is null)
            return AdminThreadResult.Failure([AdminThreadNotFoundError()]);

        return AdminThreadResult.Success(thread);
    }

    public async Task<AdminMessagePageResult> ListMessagesAsync(Guid userId, int page, CancellationToken cancellationToken = default)
    {
        ModerationError? invalidPage = ValidatePage(page);

        if (invalidPage is not null)
            return AdminMessagePageResult.Failure([invalidPage]);

        AdminMessagePage? messages = await adminThreadRepository.ListMessagesAsync(userId, page, AdminMessageRules.PageSize, cancellationToken);

        if (messages is null)
            return AdminMessagePageResult.Failure([AdminThreadNotFoundError()]);

        return AdminMessagePageResult.Success(messages);
    }

    public async Task<AdminMessageResult> ReplyAsync(Guid userId, string text, CancellationToken cancellationToken = default)
    {
        string trimmed = text.Trim();
        ModerationError? invalidText = ValidateText(trimmed);

        if (invalidText is not null)
            return AdminMessageResult.Failure([invalidText]);

        AdminMessage? message = await adminThreadRepository.ReplyAsUserAsync(userId, trimmed, timeProvider.GetUtcNow().UtcDateTime, cancellationToken);

        if (message is null)
            return AdminMessageResult.Failure([AdminThreadNotFoundError()]);

        return AdminMessageResult.Success(message);
    }

    public async Task<AdminThreadReadResult> MarkReadAsync(Guid userId, DateTime seenAt, CancellationToken cancellationToken = default)
    {
        bool marked = await adminThreadRepository.MarkUserReadAsync(userId, seenAt, timeProvider.GetUtcNow().UtcDateTime, cancellationToken);

        if (!marked)
            return AdminThreadReadResult.Failure([AdminThreadNotFoundError()]);

        return AdminThreadReadResult.Success();
    }

    public async Task<AdminMessageResult> AcknowledgeAsync(Guid userId, Guid messageId, CancellationToken cancellationToken = default)
    {
        AdminMessage? message = await adminThreadRepository.GetMessageForUserAsync(userId, messageId, cancellationToken);

        if (message is null)
            return AdminMessageResult.Failure([MessageNotFoundError()]);

        if (!message.IsWarning || !message.IsFromAdmin)
            return AdminMessageResult.Failure([new ModerationError(ModerationErrorCodes.NotAWarning, "Only a warning can be acknowledged.")]);

        AdminMessage? acknowledged = await adminThreadRepository.AcknowledgeAsync(userId, messageId, timeProvider.GetUtcNow().UtcDateTime, cancellationToken);

        if (acknowledged is null)
            return AdminMessageResult.Failure([MessageNotFoundError()]);

        return AdminMessageResult.Success(acknowledged);
    }

    public async Task<PendingWarning?> GetPendingWarningAsync(Guid userId, CancellationToken cancellationToken = default)
    {
        PendingWarning? warning = await adminThreadRepository.GetPendingWarningAsync(userId, cancellationToken);

        return warning;
    }

    public async Task<int> CountUnreadMessagesAsync(Guid userId, bool isAdmin, CancellationToken cancellationToken = default)
    {
        int count = await adminThreadRepository.CountUnreadForUserAsync(userId, cancellationToken);

        if (isAdmin)
            count += await adminThreadRepository.CountUnreadForAdminsAsync(userId, cancellationToken);

        return count;
    }

    public async Task<AdminThreadPageResult> ListForAdminsAsync(Guid adminId, bool isAdmin, int page, CancellationToken cancellationToken = default)
    {
        if (!isAdmin)
            return AdminThreadPageResult.Failure([NotAdminError()]);

        ModerationError? invalidPage = ValidatePage(page);

        if (invalidPage is not null)
            return AdminThreadPageResult.Failure([invalidPage]);

        AdminThreadPage threads = await adminThreadRepository.ListForAdminsAsync(adminId, page, AdminMessageRules.PageSize, cancellationToken);

        return AdminThreadPageResult.Success(threads);
    }

    private static ModerationError? ValidateText(string text)
    {
        if (text.Length == 0)
            return new ModerationError(ModerationErrorCodes.MessageTextRequired, "A message needs some text.");

        if (text.Length > AdminMessageRules.TextMaxLength)
            return new ModerationError(ModerationErrorCodes.MessageTextTooLong, $"A message must be at most {AdminMessageRules.TextMaxLength} characters.");

        return null;
    }

    private static ModerationError? ValidatePage(int page)
    {
        if (page < 1)
            return new ModerationError(ModerationErrorCodes.InvalidPage, "Page must be 1 or greater.");

        if (page > int.MaxValue / AdminMessageRules.PageSize)
            return new ModerationError(ModerationErrorCodes.InvalidPage, "Page is too large.");

        return null;
    }

    private static ModerationError NotAdminError()
    {
        return new ModerationError(ModerationErrorCodes.NotAdmin, "Only an admin can use the admin conversation of another user.");
    }

    private static ModerationError UserNotFoundError()
    {
        return new ModerationError(ModerationErrorCodes.UserNotFound, "The user does not exist.");
    }

    private static ModerationError AdminThreadNotFoundError()
    {
        return new ModerationError(ModerationErrorCodes.AdminThreadNotFound, "The admin conversation does not exist.");
    }

    private static ModerationError MessageNotFoundError()
    {
        return new ModerationError(ModerationErrorCodes.MessageNotFound, "The message does not exist.");
    }

    private static ModerationError SenderNotFoundError()
    {
        return new ModerationError(ModerationErrorCodes.SenderNotFound, "The sending user does not exist.");
    }
}
