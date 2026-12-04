using PigeonWatch.BusinessObjects;
using PigeonWatch.Data.Repositories;

namespace PigeonWatch.BusinessLogic.Services;

public class UserModerationService(
    IUserBanRepository userBanRepository,
    IUserModerationRepository userModerationRepository,
    TimeProvider timeProvider) : IUserModerationService
{
    private static readonly HashSet<int> userPageSizes =
    [
        ModerationRules.UserPageSizeSmall,
        ModerationRules.UserPageSizeMedium,
        ModerationRules.UserPageSizeLarge
    ];

    public async Task<UserBanResult> BanAsync(Guid adminId, bool isAdmin, Guid targetId, DateTime? endsAt, string reason, CancellationToken cancellationToken = default)
    {
        if (!isAdmin)
            return UserBanResult.Failure([NotAdminError()]);

        string trimmedReason = reason.Trim();

        if (trimmedReason.Length == 0)
            return UserBanResult.Failure([new ModerationError(ModerationErrorCodes.BanReasonRequired, "A ban needs a reason.")]);

        DateTime now = timeProvider.GetUtcNow().UtcDateTime;

        if (endsAt is not null && endsAt.Value <= now)
            return UserBanResult.Failure([new ModerationError(ModerationErrorCodes.BanEndInPast, "The end of a ban must be in the future.")]);

        ModerationTarget? target = await userModerationRepository.GetTargetAsync(targetId, cancellationToken);

        if (target is null)
            return UserBanResult.Failure([UserNotFoundError()]);

        if (target.Id == adminId)
            return UserBanResult.Failure([new ModerationError(ModerationErrorCodes.CannotModerateSelf, "An admin cannot moderate their own account.")]);

        if (target.IsAdmin)
            return UserBanResult.Failure([new ModerationError(ModerationErrorCodes.CannotModerateAdmin, "An admin account cannot be banned.")]);

        UserBan ban = await userBanRepository.BanAsync(targetId, endsAt, trimmedReason, adminId, now, cancellationToken);
        await userModerationRepository.RotateSecurityStampAsync(targetId, cancellationToken);

        return UserBanResult.Success(ban);
    }

    public async Task<UserBanResult> UnbanAsync(Guid adminId, bool isAdmin, Guid targetId, CancellationToken cancellationToken = default)
    {
        if (!isAdmin)
            return UserBanResult.Failure([NotAdminError()]);

        ModerationTarget? target = await userModerationRepository.GetTargetAsync(targetId, cancellationToken);

        if (target is null)
            return UserBanResult.Failure([UserNotFoundError()]);

        await userBanRepository.LiftActiveBanAsync(targetId, adminId, timeProvider.GetUtcNow().UtcDateTime, cancellationToken);

        return UserBanResult.Success(null);
    }

    public async Task<bool> IsBannedAsync(Guid userId, CancellationToken cancellationToken = default)
    {
        bool banned = await userBanRepository.IsUserBannedAsync(userId, timeProvider.GetUtcNow().UtcDateTime, cancellationToken);

        return banned;
    }

    public async Task<UserBan?> GetActiveBanAsync(Guid userId, CancellationToken cancellationToken = default)
    {
        UserBan? ban = await userBanRepository.GetActiveBanAsync(userId, timeProvider.GetUtcNow().UtcDateTime, cancellationToken);

        return ban;
    }

    public async Task<AdminUserPageResult> SearchUsersAsync(bool isAdmin, string? query, int page, int pageSize, CancellationToken cancellationToken = default)
    {
        if (!isAdmin)
            return AdminUserPageResult.Failure([NotAdminError()]);

        List<ModerationError> errors = ValidateUserPage(page, pageSize);

        if (errors.Count > 0)
            return AdminUserPageResult.Failure(errors);

        string? trimmedQuery = string.IsNullOrWhiteSpace(query) ? null : query.Trim();
        AdminUserPage users = await userModerationRepository.SearchUsersAsync(
            trimmedQuery,
            page,
            pageSize,
            timeProvider.GetUtcNow().UtcDateTime,
            cancellationToken);

        return AdminUserPageResult.Success(users);
    }

    public async Task<AdminUserDetailResult> GetUserAsync(bool isAdmin, Guid userId, CancellationToken cancellationToken = default)
    {
        if (!isAdmin)
            return AdminUserDetailResult.Failure([NotAdminError()]);

        AdminUserDetail? user = await userModerationRepository.GetUserAsync(userId, timeProvider.GetUtcNow().UtcDateTime, cancellationToken);

        if (user is null)
            return AdminUserDetailResult.Failure([UserNotFoundError()]);

        return AdminUserDetailResult.Success(user);
    }

    private static List<ModerationError> ValidateUserPage(int page, int pageSize)
    {
        List<ModerationError> errors = [];

        if (page < 1)
            errors.Add(new ModerationError(ModerationErrorCodes.InvalidPage, "Page must be between 1 and the last addressable page."));
        else if (userPageSizes.Contains(pageSize) && page > int.MaxValue / pageSize)
            errors.Add(new ModerationError(ModerationErrorCodes.InvalidPage, "Page must be between 1 and the last addressable page."));

        if (!userPageSizes.Contains(pageSize))
            errors.Add(new ModerationError(ModerationErrorCodes.InvalidPageSize, "Page size must be 10, 20 or 30."));

        return errors;
    }

    private static ModerationError NotAdminError()
    {
        return new ModerationError(ModerationErrorCodes.NotAdmin, "Only an admin can moderate a user.");
    }

    private static ModerationError UserNotFoundError()
    {
        return new ModerationError(ModerationErrorCodes.UserNotFound, "The user does not exist.");
    }
}
