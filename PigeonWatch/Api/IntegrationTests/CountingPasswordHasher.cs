using Microsoft.AspNetCore.Identity;
using PigeonWatch.Data.Identity;

namespace PigeonWatch.IntegrationTests;

public sealed class CountingPasswordHasher : IPasswordHasher<ApplicationUser>
{
    private readonly PasswordHasher<ApplicationUser> inner = new();
    private int verifications;

    public int Verifications => Volatile.Read(ref verifications);

    public void Reset()
    {
        Interlocked.Exchange(ref verifications, 0);
    }

    public string HashPassword(ApplicationUser user, string password)
    {
        return inner.HashPassword(user, password);
    }

    public PasswordVerificationResult VerifyHashedPassword(ApplicationUser user, string hashedPassword, string providedPassword)
    {
        Interlocked.Increment(ref verifications);

        return inner.VerifyHashedPassword(user, hashedPassword, providedPassword);
    }
}
