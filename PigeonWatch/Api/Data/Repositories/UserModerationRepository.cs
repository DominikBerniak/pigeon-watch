using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using PigeonWatch.BusinessObjects;
using PigeonWatch.Data.Identity;

namespace PigeonWatch.Data.Repositories;

public class UserModerationRepository(
    PigeonWatchDbContext db,
    UserManager<ApplicationUser> userManager,
    ILookupNormalizer lookupNormalizer) : IUserModerationRepository
{
    public async Task<ModerationTarget?> GetTargetAsync(Guid userId, CancellationToken cancellationToken = default)
    {
        string normalizedAdminRole = lookupNormalizer.NormalizeName(RoleNames.Admin);
        ModerationTarget? target = await db.UserAccounts
            .AsNoTracking()
            .Where(e => e.Id == userId)
            .Select(e => new ModerationTarget(
                e.Id,
                db.UserRoles.Any(userRole => userRole.UserId == e.Id && userRole.Role.NormalizedName == normalizedAdminRole)))
            .FirstOrDefaultAsync(cancellationToken);

        return target;
    }

    public async Task RotateSecurityStampAsync(Guid userId, CancellationToken cancellationToken = default)
    {
        cancellationToken.ThrowIfCancellationRequested();

        ApplicationUser user = await userManager.FindByIdAsync(userId.ToString())
            ?? throw new InvalidOperationException($"User {userId} does not exist, so its security stamp cannot be rotated.");
        IdentityResult result = await userManager.UpdateSecurityStampAsync(user);

        if (!result.Succeeded)
            throw new InvalidOperationException($"Rotating the security stamp of user {userId} failed with {string.Join(", ", result.Errors.Select(error => error.Code))}.");
    }
}
