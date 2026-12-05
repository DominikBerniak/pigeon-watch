using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Options;
using Microsoft.EntityFrameworkCore.Migrations;
using PigeonWatch.Data;
using PigeonWatch.Data.Auditing;
using PigeonWatch.Data.Conventions;
using PigeonWatch.Data.Diagnostics;
using PigeonWatch.Data.Mappers;
using PigeonWatch.Data.Repositories;
using PigeonWatch.Data.Storage;

namespace PigeonWatch.DependencyInjection;

public static class DataServiceCollectionExtensions
{
    public static IServiceCollection AddData(this IServiceCollection services, IConfiguration configuration)
    {
        services.TryAddSingleton(TimeProvider.System);
        services.AddHttpContextAccessor();
        services.AddScoped<ICurrentUserProvider, HttpContextCurrentUserProvider>();
        services.AddScoped<ISaveChangesInterceptor, AuditSaveChangesInterceptor>();
        services.AddProblemDetails();
        services.AddExceptionHandler<DatabaseUnavailableExceptionHandler>();
        services.AddExceptionHandler<PhotoStorageUnavailableExceptionHandler>();

        services.AddSingleton<IValidateOptions<BlobStorageOptions>, BlobStorageOptionsValidator>();
        services.AddOptions<BlobStorageOptions>()
            .Bind(configuration.GetSection(BlobStorageOptions.SectionName))
            .ValidateOnStart();
        services.AddSingleton<ISightingPhotoStore>(serviceProvider =>
        {
            BlobStorageOptions options = serviceProvider.GetRequiredService<IOptions<BlobStorageOptions>>().Value;

            if (string.IsNullOrWhiteSpace(options.LocalDirectory))
                return new AzureBlobSightingPhotoStore(options);

            IHostEnvironment environment = serviceProvider.GetRequiredService<IHostEnvironment>();
            string localDirectory = Path.Combine(environment.ContentRootPath, options.LocalDirectory);

            return new LocalFolderSightingPhotoStore(localDirectory);
        });

        services.AddDbContext<PigeonWatchDbContext>((serviceProvider, options) =>
            options
                .AddInterceptors(serviceProvider.GetServices<ISaveChangesInterceptor>())
                .UseSqlServer(
                    configuration.GetConnectionString("Default"),
                    sql => sql
                        .EnableRetryOnFailure()
                        .MigrationsHistoryTable(UpperSnakeCaseMigrationsHistory.HistoryTableName))
                .ReplaceService<IHistoryRepository, UpperSnakeCaseMigrationsHistory>());

        services.AddScoped<IUserAccountMapper, UserAccountMapper>();
        services.AddScoped<IRoleMapper, RoleMapper>();
        services.AddScoped<IAccountRepository, AccountRepository>();
        services.AddScoped<ISightingMapper, SightingMapper>();
        services.AddScoped<ISightingRepository, SightingRepository>();
        services.AddScoped<ISightingCommentMapper, SightingCommentMapper>();
        services.AddScoped<ISightingCommentRepository, SightingCommentRepository>();
        services.AddScoped<ISightingThreadMapper, SightingThreadMapper>();
        services.AddScoped<ISightingThreadRepository, SightingThreadRepository>();
        services.AddScoped<IUserBanMapper, UserBanMapper>();
        services.AddScoped<IUserBanRepository, UserBanRepository>();
        services.AddScoped<IAdminUserMapper, AdminUserMapper>();
        services.AddScoped<IUserModerationRepository, UserModerationRepository>();
        services.AddScoped<IAdminThreadMapper, AdminThreadMapper>();
        services.AddScoped<IAdminThreadRepository, AdminThreadRepository>();

        return services;
    }
}
