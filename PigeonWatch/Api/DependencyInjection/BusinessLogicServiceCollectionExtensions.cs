using Microsoft.Extensions.DependencyInjection;
using PigeonWatch.BusinessLogic.Services;

namespace PigeonWatch.DependencyInjection;

public static class BusinessLogicServiceCollectionExtensions
{
    public static IServiceCollection AddBusinessLogic(this IServiceCollection services)
    {
        services.AddScoped<IAccountService, AccountService>();
        services.AddScoped<IAdminThreadService, AdminThreadService>();
        services.AddScoped<IClientConfigurationService, ClientConfigurationService>();
        services.AddScoped<IGeoDistanceCalculator, GeoDistanceCalculator>();
        services.AddScoped<IGeneralConfigurationService, GeneralConfigurationService>();
        services.AddScoped<IPhotoNormalizationProvider, PhotoNormalizationProvider>();
        services.AddScoped<IPhotoThumbnailProvider, PhotoThumbnailProvider>();
        services.AddScoped<ISightingCommentService, SightingCommentService>();
        services.AddScoped<ISightingService, SightingService>();
        services.AddScoped<ISightingStatusTransitionProvider, SightingStatusTransitionProvider>();
        services.AddScoped<ISightingThreadService, SightingThreadService>();
        services.AddScoped<ISightingVisibilityProvider, SightingVisibilityProvider>();
        services.AddScoped<ISubmissionCooldownProvider, SubmissionCooldownProvider>();
        services.AddScoped<IUiResourceService, UiResourceService>();
        services.AddScoped<IUserModerationService, UserModerationService>();

        return services;
    }
}
