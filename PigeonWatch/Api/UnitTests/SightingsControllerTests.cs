using System.Reflection;
using System.Security.Claims;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Infrastructure;
using Microsoft.AspNetCore.Mvc.ModelBinding;
using Microsoft.Extensions.Logging.Abstractions;
using NSubstitute;
using PigeonWatch.BusinessLogic.Services;
using PigeonWatch.BusinessObjects;
using PigeonWatch.WebApi.Controllers;
using PigeonWatch.WebApi.Mappers;
using PigeonWatch.WebApi.Models;
using PigeonWatch.WebApi.ViewModelCreators;

namespace PigeonWatch.UnitTests;

public class SightingsControllerTests
{
    private readonly ISightingService sightingService = Substitute.For<ISightingService>();
    private readonly CancellationToken cancellationToken = TestContext.Current.CancellationToken;

    [Fact]
    public async Task Create_returns_201_with_the_created_sighting()
    {
        Guid userId = Guid.NewGuid();
        Sighting created = Sighting();
        sightingService
            .CreateAsync(Arg.Any<NewSighting>(), Arg.Any<CancellationToken>())
            .Returns(SightingCreateResult.Success(created, null));
        SightingsController controller = CreateController(Authenticated(userId));

        ActionResult<SightingModel> result = await controller.Create(Request(), cancellationToken);

        CreatedAtActionResult createdResult = Assert.IsType<CreatedAtActionResult>(result.Result);
        SightingModel model = Assert.IsType<SightingModel>(createdResult.Value);
        Assert.Equal(StatusCodes.Status201Created, createdResult.StatusCode);
        Assert.Equal(nameof(SightingsController.Get), createdResult.ActionName);
        Assert.Equal(created.Id, createdResult.RouteValues!["id"]);
        Assert.Equal(created.Id, model.Id);
        Assert.Equal("Grey", model.Name);
        Assert.Equal("Limping near the fountain", model.Description);
        Assert.Equal("Cannot fly", model.Behaviour);
        Assert.Equal(52.2297, model.Latitude);
        Assert.Equal(21.0122, model.Longitude);
        Assert.Equal(2, model.Status);
        Assert.Equal(3, model.Criticality);
        Assert.Equal("Pidgey", model.ReporterDisplayName);
        Assert.Equal(created.CreatedAt, model.CreatedAt);
        Assert.False(model.IsMine);
    }

    [Fact]
    public async Task Create_marks_the_created_sighting_as_mine_for_its_reporter()
    {
        Guid userId = Guid.NewGuid();
        sightingService
            .CreateAsync(Arg.Any<NewSighting>(), Arg.Any<CancellationToken>())
            .Returns(SightingCreateResult.Success(Sighting(userId), null));
        SightingsController controller = CreateController(Authenticated(userId));

        ActionResult<SightingModel> result = await controller.Create(Request(), cancellationToken);

        SightingModel model = Assert.IsType<SightingModel>(Assert.IsType<CreatedAtActionResult>(result.Result).Value);
        Assert.True(model.IsMine);
    }

    [Fact]
    public async Task Create_returns_the_edit_permissions_from_the_create_result_without_asking_the_service_again()
    {
        Guid userId = Guid.NewGuid();
        SightingEditPermissions permissions = new(true, [SightingStatus.AtTheVet, SightingStatus.InHomeCare, SightingStatus.Released]);
        sightingService
            .CreateAsync(Arg.Any<NewSighting>(), Arg.Any<CancellationToken>())
            .Returns(SightingCreateResult.Success(Sighting(userId), permissions));
        SightingsController controller = CreateController(Authenticated(userId));

        ActionResult<SightingModel> result = await controller.Create(Request(), cancellationToken);

        SightingModel model = Assert.IsType<SightingModel>(Assert.IsType<CreatedAtActionResult>(result.Result).Value);
        Assert.NotNull(model.EditPermissions);
        Assert.True(model.EditPermissions.CanEditDescription);
        Assert.Equal([3, 4, 7], model.EditPermissions.AllowedNextStatuses);
        await sightingService.DidNotReceive().GetEditPermissionsAsync(Arg.Any<Sighting>(), Arg.Any<Guid>(), Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task Create_maps_the_request_with_the_current_user_as_reporter()
    {
        Guid userId = Guid.NewGuid();
        sightingService
            .CreateAsync(Arg.Any<NewSighting>(), Arg.Any<CancellationToken>())
            .Returns(SightingCreateResult.Success(Sighting(), null));
        SightingsController controller = CreateController(Authenticated(userId));

        await controller.Create(Request(), cancellationToken);

        await sightingService.Received(1).CreateAsync(
            new NewSighting(userId, "Grey", "Limping near the fountain", "Cannot fly", 52.2297, 21.0122, SightingStatus.Caught, SightingCriticality.Urgent),
            Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task Create_returns_400_with_retry_after_seconds_while_the_cooldown_is_active()
    {
        sightingService
            .CreateAsync(Arg.Any<NewSighting>(), Arg.Any<CancellationToken>())
            .Returns(SightingCreateResult.CooldownFailure(new SightingError(SightingErrorCodes.CooldownActive, "wait"), 42));
        SightingsController controller = CreateController(Authenticated(Guid.NewGuid()));

        ActionResult<SightingModel> result = await controller.Create(Request(), cancellationToken);

        ValidationProblemDetails problem = Assert.IsType<ValidationProblemDetails>(Assert.IsType<BadRequestObjectResult>(result.Result).Value);
        Assert.Equal([SightingErrorCodes.CooldownActive], problem.Errors.Keys);
        Assert.Equal(42, problem.Extensions["retryAfterSeconds"]);
        Assert.Equal("42", controller.Response.Headers.RetryAfter.ToString());
    }

    [Fact]
    public async Task Create_returns_400_keyed_by_code_without_retry_after_for_a_validation_failure()
    {
        sightingService
            .CreateAsync(Arg.Any<NewSighting>(), Arg.Any<CancellationToken>())
            .Returns(SightingCreateResult.Failure(
            [
                new SightingError(SightingErrorCodes.InvalidInitialStatus, "status"),
                new SightingError(SightingErrorCodes.InvalidCriticality, "criticality")
            ]));
        SightingsController controller = CreateController(Authenticated(Guid.NewGuid()));

        ActionResult<SightingModel> result = await controller.Create(Request(), cancellationToken);

        ValidationProblemDetails problem = Assert.IsType<ValidationProblemDetails>(Assert.IsType<BadRequestObjectResult>(result.Result).Value);
        Assert.Equal(
            [SightingErrorCodes.InvalidCriticality, SightingErrorCodes.InvalidInitialStatus],
            problem.Errors.Keys.Order(StringComparer.Ordinal));
        Assert.False(problem.Extensions.ContainsKey("retryAfterSeconds"));
        Assert.False(controller.Response.Headers.ContainsKey("Retry-After"));
    }

    [Fact]
    public async Task Create_returns_401_when_the_name_identifier_claim_is_missing()
    {
        SightingsController controller = CreateController(new ClaimsPrincipal(new ClaimsIdentity()));

        ActionResult<SightingModel> result = await controller.Create(Request(), cancellationToken);

        Assert.IsType<UnauthorizedResult>(result.Result);
        await sightingService.DidNotReceive().CreateAsync(Arg.Any<NewSighting>(), Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task Create_returns_401_when_the_reporter_no_longer_exists()
    {
        sightingService
            .CreateAsync(Arg.Any<NewSighting>(), Arg.Any<CancellationToken>())
            .Returns(SightingCreateResult.Failure([new SightingError(SightingErrorCodes.ReporterNotFound, "missing")]));
        SightingsController controller = CreateController(Authenticated(Guid.NewGuid()));

        ActionResult<SightingModel> result = await controller.Create(Request(), cancellationToken);

        Assert.IsType<UnauthorizedResult>(result.Result);
    }

    [Fact]
    public async Task Update_returns_200_with_the_updated_sighting_and_its_edit_permissions()
    {
        Guid userId = Guid.NewGuid();
        Sighting updated = Sighting(userId);
        SightingEditPermissions permissions = new(false, [SightingStatus.AtTheVet, SightingStatus.Released]);
        sightingService
            .UpdateAsync(Arg.Any<SightingUpdate>(), Arg.Any<bool>(), Arg.Any<CancellationToken>())
            .Returns(SightingUpdateResult.Success(updated, permissions));
        SightingsController controller = CreateController(Authenticated(userId));

        ActionResult<SightingModel> result = await controller.Update(updated.Id, UpdateRequest(), cancellationToken);

        SightingModel model = Assert.IsType<SightingModel>(Assert.IsType<OkObjectResult>(result.Result).Value);
        Assert.Equal(updated.Id, model.Id);
        Assert.True(model.IsMine);
        Assert.NotNull(model.EditPermissions);
        Assert.False(model.EditPermissions.CanEditDescription);
        Assert.Equal([3, 7], model.EditPermissions.AllowedNextStatuses);
    }

    [Fact]
    public async Task Update_maps_the_request_with_the_route_id_and_the_current_user()
    {
        Guid userId = Guid.NewGuid();
        Guid sightingId = Guid.NewGuid();
        sightingService
            .UpdateAsync(Arg.Any<SightingUpdate>(), Arg.Any<bool>(), Arg.Any<CancellationToken>())
            .Returns(SightingUpdateResult.Success(Sighting(userId), null));
        SightingsController controller = CreateController(Authenticated(userId));

        await controller.Update(sightingId, UpdateRequest(), cancellationToken);

        await sightingService.Received(1).UpdateAsync(
            new SightingUpdate(sightingId, userId, "Grey", "Limping near the fountain", "Cannot fly", SightingStatus.Caught, SightingCriticality.Urgent, null, true),
            false,
            Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task Update_returns_404_for_an_unknown_sighting()
    {
        sightingService
            .UpdateAsync(Arg.Any<SightingUpdate>(), Arg.Any<bool>(), Arg.Any<CancellationToken>())
            .Returns(SightingUpdateResult.Failure([new SightingError(SightingErrorCodes.SightingNotFound, "missing")]));
        SightingsController controller = CreateController(Authenticated(Guid.NewGuid()));

        ActionResult<SightingModel> result = await controller.Update(Guid.NewGuid(), UpdateRequest(), cancellationToken);

        Assert.IsType<NotFoundResult>(result.Result);
    }

    [Fact]
    public async Task Update_returns_403_for_someone_who_is_not_the_owner()
    {
        sightingService
            .UpdateAsync(Arg.Any<SightingUpdate>(), Arg.Any<bool>(), Arg.Any<CancellationToken>())
            .Returns(SightingUpdateResult.Failure([new SightingError(SightingErrorCodes.NotSightingOwner, "not owner")]));
        SightingsController controller = CreateController(Authenticated(Guid.NewGuid()));

        ActionResult<SightingModel> result = await controller.Update(Guid.NewGuid(), UpdateRequest(), cancellationToken);

        StatusCodeResult forbidden = Assert.IsType<StatusCodeResult>(result.Result);
        Assert.Equal(StatusCodes.Status403Forbidden, forbidden.StatusCode);
    }

    [Theory]
    [InlineData(SightingErrorCodes.InvalidStatus)]
    [InlineData(SightingErrorCodes.InvalidCriticality)]
    [InlineData(SightingErrorCodes.InvalidStatusTransition)]
    [InlineData(SightingErrorCodes.DescriptionRequired)]
    [InlineData(SightingErrorCodes.DescriptionLocked)]
    [InlineData(SightingErrorCodes.PhotoConflict)]
    [InlineData(SightingErrorCodes.PhotoUnreadable)]
    [InlineData(SightingErrorCodes.SightingRemoved)]
    public async Task Update_returns_400_keyed_by_code_for_every_other_failure(string code)
    {
        sightingService
            .UpdateAsync(Arg.Any<SightingUpdate>(), Arg.Any<bool>(), Arg.Any<CancellationToken>())
            .Returns(SightingUpdateResult.Failure([new SightingError(code, "rejected")]));
        SightingsController controller = CreateController(Authenticated(Guid.NewGuid()));

        ActionResult<SightingModel> result = await controller.Update(Guid.NewGuid(), UpdateRequest(), cancellationToken);

        ValidationProblemDetails problem = Assert.IsType<ValidationProblemDetails>(Assert.IsType<BadRequestObjectResult>(result.Result).Value);
        Assert.Equal([code], problem.Errors.Keys);
    }

    [Fact]
    public async Task Update_returns_401_when_the_name_identifier_claim_is_missing()
    {
        SightingsController controller = CreateController(new ClaimsPrincipal(new ClaimsIdentity()));

        ActionResult<SightingModel> result = await controller.Update(Guid.NewGuid(), UpdateRequest(), cancellationToken);

        Assert.IsType<UnauthorizedResult>(result.Result);
        await sightingService.DidNotReceive().UpdateAsync(Arg.Any<SightingUpdate>(), Arg.Any<bool>(), Arg.Any<CancellationToken>());
    }

    [Fact]
    public void Update_request_model_has_no_location_or_ownership_properties()
    {
        PropertyInfo[] properties = typeof(UpdateSightingRequestModel).GetProperties();

        Assert.Equal(
            ["Behaviour", "Criticality", "Description", "Name", "Photo", "RemovePhoto", "Status"],
            properties.Select(property => property.Name).Order(StringComparer.Ordinal));
    }

    [Fact]
    public async Task Remove_returns_200_with_the_removed_sighting_and_its_removal_time()
    {
        Guid adminId = Guid.NewGuid();
        DateTime removedAt = new(2026, 11, 17, 9, 30, 0, DateTimeKind.Utc);
        Sighting removed = Sighting() with { RemovedAt = removedAt };
        sightingService.RemoveAsync(removed.Id, adminId, true, Arg.Any<CancellationToken>()).Returns(SightingRemovalResult.Success(removed));
        SightingsController controller = CreateController(Admin(adminId));

        ActionResult<SightingModel> result = await controller.Remove(removed.Id, cancellationToken);

        SightingModel model = Assert.IsType<SightingModel>(Assert.IsType<OkObjectResult>(result.Result).Value);
        Assert.Equal(removed.Id, model.Id);
        Assert.Equal(removedAt, model.RemovedAt);
        Assert.False(model.IsMine);
        Assert.Null(model.EditPermissions);
    }

    [Fact]
    public async Task Remove_tells_the_service_whether_the_caller_holds_the_admin_role()
    {
        Guid adminId = Guid.NewGuid();
        Guid memberId = Guid.NewGuid();
        Guid sightingId = Guid.NewGuid();
        sightingService
            .RemoveAsync(Arg.Any<Guid>(), Arg.Any<Guid>(), Arg.Any<bool>(), Arg.Any<CancellationToken>())
            .Returns(SightingRemovalResult.Failure([new SightingError(SightingErrorCodes.NotAdmin, "not admin")]));

        await CreateController(Admin(adminId)).Remove(sightingId, cancellationToken);
        await CreateController(Authenticated(memberId)).Remove(sightingId, cancellationToken);

        await sightingService.Received(1).RemoveAsync(sightingId, adminId, true, Arg.Any<CancellationToken>());
        await sightingService.Received(1).RemoveAsync(sightingId, memberId, false, Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task Remove_returns_403_for_a_caller_who_is_not_an_admin()
    {
        sightingService
            .RemoveAsync(Arg.Any<Guid>(), Arg.Any<Guid>(), Arg.Any<bool>(), Arg.Any<CancellationToken>())
            .Returns(SightingRemovalResult.Failure([new SightingError(SightingErrorCodes.NotAdmin, "not admin")]));
        SightingsController controller = CreateController(Authenticated(Guid.NewGuid()));

        ActionResult<SightingModel> result = await controller.Remove(Guid.NewGuid(), cancellationToken);

        StatusCodeResult forbidden = Assert.IsType<StatusCodeResult>(result.Result);
        Assert.Equal(StatusCodes.Status403Forbidden, forbidden.StatusCode);
    }

    [Fact]
    public async Task Remove_returns_404_for_an_unknown_sighting()
    {
        sightingService
            .RemoveAsync(Arg.Any<Guid>(), Arg.Any<Guid>(), Arg.Any<bool>(), Arg.Any<CancellationToken>())
            .Returns(SightingRemovalResult.Failure([new SightingError(SightingErrorCodes.SightingNotFound, "missing")]));
        SightingsController controller = CreateController(Admin(Guid.NewGuid()));

        ActionResult<SightingModel> result = await controller.Remove(Guid.NewGuid(), cancellationToken);

        Assert.IsType<NotFoundResult>(result.Result);
    }

    [Fact]
    public async Task Remove_returns_401_when_the_name_identifier_claim_is_missing()
    {
        SightingsController controller = CreateController(new ClaimsPrincipal(new ClaimsIdentity([new Claim(ClaimTypes.Role, RoleNames.Admin)])));

        ActionResult<SightingModel> result = await controller.Remove(Guid.NewGuid(), cancellationToken);

        Assert.IsType<UnauthorizedResult>(result.Result);
        await sightingService.DidNotReceive().RemoveAsync(Arg.Any<Guid>(), Arg.Any<Guid>(), Arg.Any<bool>(), Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task Restore_returns_200_with_the_restored_sighting()
    {
        Sighting restored = Sighting();
        sightingService.RestoreAsync(restored.Id, true, Arg.Any<CancellationToken>()).Returns(SightingRemovalResult.Success(restored));
        SightingsController controller = CreateController(Admin(Guid.NewGuid()));

        ActionResult<SightingModel> result = await controller.Restore(restored.Id, cancellationToken);

        SightingModel model = Assert.IsType<SightingModel>(Assert.IsType<OkObjectResult>(result.Result).Value);
        Assert.Equal(restored.Id, model.Id);
        Assert.Null(model.RemovedAt);
    }

    [Fact]
    public async Task Restore_returns_403_for_a_caller_who_is_not_an_admin()
    {
        Guid sightingId = Guid.NewGuid();
        sightingService
            .RestoreAsync(sightingId, false, Arg.Any<CancellationToken>())
            .Returns(SightingRemovalResult.Failure([new SightingError(SightingErrorCodes.NotAdmin, "not admin")]));
        SightingsController controller = CreateController(Authenticated(Guid.NewGuid()));

        ActionResult<SightingModel> result = await controller.Restore(sightingId, cancellationToken);

        StatusCodeResult forbidden = Assert.IsType<StatusCodeResult>(result.Result);
        Assert.Equal(StatusCodes.Status403Forbidden, forbidden.StatusCode);
    }

    [Fact]
    public async Task Restore_returns_404_for_an_unknown_sighting()
    {
        sightingService
            .RestoreAsync(Arg.Any<Guid>(), Arg.Any<bool>(), Arg.Any<CancellationToken>())
            .Returns(SightingRemovalResult.Failure([new SightingError(SightingErrorCodes.SightingNotFound, "missing")]));
        SightingsController controller = CreateController(Admin(Guid.NewGuid()));

        ActionResult<SightingModel> result = await controller.Restore(Guid.NewGuid(), cancellationToken);

        Assert.IsType<NotFoundResult>(result.Result);
    }

    [Fact]
    public async Task Get_returns_the_sighting_without_caching()
    {
        Sighting stored = Sighting();
        sightingService.GetAsync(stored.Id, Arg.Any<Guid>(), Arg.Any<bool>(), Arg.Any<CancellationToken>()).Returns(stored);
        SightingsController controller = CreateController(Authenticated(Guid.NewGuid()));

        ActionResult<SightingModel> result = await controller.Get(stored.Id, cancellationToken);

        SightingModel model = Assert.IsType<SightingModel>(Assert.IsType<OkObjectResult>(result.Result).Value);
        Assert.Equal(stored.Id, model.Id);
        Assert.Equal("private, no-store", controller.Response.Headers.CacheControl.ToString());
    }

    [Fact]
    public async Task Get_marks_the_sighting_as_mine_only_for_its_reporter()
    {
        Guid userId = Guid.NewGuid();
        Sighting own = Sighting(userId);
        Sighting foreign = Sighting();
        sightingService.GetAsync(own.Id, Arg.Any<Guid>(), Arg.Any<bool>(), Arg.Any<CancellationToken>()).Returns(own);
        sightingService.GetAsync(foreign.Id, Arg.Any<Guid>(), Arg.Any<bool>(), Arg.Any<CancellationToken>()).Returns(foreign);
        SightingsController controller = CreateController(Authenticated(userId));

        ActionResult<SightingModel> ownResult = await controller.Get(own.Id, cancellationToken);
        ActionResult<SightingModel> foreignResult = await controller.Get(foreign.Id, cancellationToken);

        Assert.True(Assert.IsType<SightingModel>(Assert.IsType<OkObjectResult>(ownResult.Result).Value).IsMine);
        Assert.False(Assert.IsType<SightingModel>(Assert.IsType<OkObjectResult>(foreignResult.Result).Value).IsMine);
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task Get_passes_the_caller_and_the_admin_role_to_the_service(bool isAdmin)
    {
        Guid userId = Guid.NewGuid();
        Sighting stored = Sighting();
        sightingService.GetAsync(stored.Id, userId, isAdmin, Arg.Any<CancellationToken>()).Returns(stored);
        SightingsController controller = CreateController(isAdmin ? Admin(userId) : Authenticated(userId));

        ActionResult<SightingModel> result = await controller.Get(stored.Id, cancellationToken);

        Assert.IsType<OkObjectResult>(result.Result);
        await sightingService.Received(1).GetAsync(stored.Id, userId, isAdmin, Arg.Any<CancellationToken>());
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task Update_passes_the_admin_role_to_the_service(bool isAdmin)
    {
        Guid userId = Guid.NewGuid();
        sightingService
            .UpdateAsync(Arg.Any<SightingUpdate>(), Arg.Any<bool>(), Arg.Any<CancellationToken>())
            .Returns(SightingUpdateResult.Failure([new SightingError(SightingErrorCodes.NotSightingOwner, "not owner")]));
        SightingsController controller = CreateController(isAdmin ? Admin(userId) : Authenticated(userId));

        await controller.Update(Guid.NewGuid(), UpdateRequest(), cancellationToken);

        await sightingService.Received(1).UpdateAsync(Arg.Any<SightingUpdate>(), isAdmin, Arg.Any<CancellationToken>());
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task Photo_and_thumbnail_pass_the_caller_and_the_admin_role_to_the_service(bool isAdmin)
    {
        Guid userId = Guid.NewGuid();
        Guid sightingId = Guid.NewGuid();
        sightingService.OpenPhotoAsync(sightingId, userId, isAdmin, Arg.Any<CancellationToken>()).Returns(new MemoryStream([0xFF, 0xD8]));
        sightingService.OpenPhotoThumbnailAsync(sightingId, userId, isAdmin, Arg.Any<CancellationToken>()).Returns(new MemoryStream([0xFF, 0xD8]));
        SightingsController controller = CreateController(isAdmin ? Admin(userId) : Authenticated(userId));

        ActionResult photo = await controller.GetPhoto(sightingId, cancellationToken);
        ActionResult thumbnail = await controller.GetPhotoThumbnail(sightingId, cancellationToken);

        Assert.IsType<FileStreamResult>(photo);
        Assert.IsType<FileStreamResult>(thumbnail);
    }

    [Fact]
    public async Task Photo_and_thumbnail_return_404_when_the_service_hides_the_photo()
    {
        SightingsController controller = CreateController(Authenticated(Guid.NewGuid()));

        ActionResult photo = await controller.GetPhoto(Guid.NewGuid(), cancellationToken);
        ActionResult thumbnail = await controller.GetPhotoThumbnail(Guid.NewGuid(), cancellationToken);

        Assert.IsType<NotFoundResult>(photo);
        Assert.IsType<NotFoundResult>(thumbnail);
    }

    [Fact]
    public async Task Photo_and_thumbnail_return_401_when_the_name_identifier_claim_is_missing()
    {
        SightingsController controller = CreateController(new ClaimsPrincipal(new ClaimsIdentity()));

        ActionResult photo = await controller.GetPhoto(Guid.NewGuid(), cancellationToken);
        ActionResult thumbnail = await controller.GetPhotoThumbnail(Guid.NewGuid(), cancellationToken);

        Assert.IsType<UnauthorizedResult>(photo);
        Assert.IsType<UnauthorizedResult>(thumbnail);
        await sightingService.DidNotReceive().OpenPhotoAsync(Arg.Any<Guid>(), Arg.Any<Guid>(), Arg.Any<bool>(), Arg.Any<CancellationToken>());
        await sightingService.DidNotReceive().OpenPhotoThumbnailAsync(Arg.Any<Guid>(), Arg.Any<Guid>(), Arg.Any<bool>(), Arg.Any<CancellationToken>());
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task Nearby_and_list_pass_the_admin_role_to_the_service(bool isAdmin)
    {
        sightingService
            .GetNearbyAsync(
                Arg.Any<double>(),
                Arg.Any<double>(),
                Arg.Any<IReadOnlyCollection<SightingStatus>>(),
                Arg.Any<IReadOnlyCollection<SightingCriticality>>(),
                Arg.Any<bool>(),
                Arg.Any<CancellationToken>())
            .Returns(SightingNearbyResult.Success([]));
        sightingService
            .GetListPageAsync(Arg.Any<SightingListQuery>(), Arg.Any<bool>(), Arg.Any<CancellationToken>())
            .Returns(SightingListResult.Success(new SightingPage([], 0)));
        Guid userId = Guid.NewGuid();
        SightingsController controller = CreateController(isAdmin ? Admin(userId) : Authenticated(userId));

        await controller.Nearby(new NearbySightingsRequestModel { Latitude = 52.1, Longitude = 21.1 }, cancellationToken);
        await controller.List(new SightingListRequestModel { Latitude = 52.1, Longitude = 21.1 }, cancellationToken);

        await sightingService.Received(1).GetNearbyAsync(
            Arg.Any<double>(),
            Arg.Any<double>(),
            Arg.Any<IReadOnlyCollection<SightingStatus>>(),
            Arg.Any<IReadOnlyCollection<SightingCriticality>>(),
            isAdmin,
            Arg.Any<CancellationToken>());
        await sightingService.Received(1).GetListPageAsync(Arg.Any<SightingListQuery>(), isAdmin, Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task Get_returns_401_when_the_name_identifier_claim_is_missing()
    {
        SightingsController controller = CreateController(new ClaimsPrincipal(new ClaimsIdentity()));

        ActionResult<SightingModel> result = await controller.Get(Guid.NewGuid(), cancellationToken);

        Assert.IsType<UnauthorizedResult>(result.Result);
        await sightingService.DidNotReceive().GetAsync(Arg.Any<Guid>(), Arg.Any<Guid>(), Arg.Any<bool>(), Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task Get_returns_404_for_an_unknown_id()
    {
        Guid unknownId = Guid.NewGuid();
        sightingService.GetAsync(unknownId, Arg.Any<Guid>(), Arg.Any<bool>(), Arg.Any<CancellationToken>()).Returns((Sighting?)null);
        SightingsController controller = CreateController(Authenticated(Guid.NewGuid()));

        ActionResult<SightingModel> result = await controller.Get(unknownId, cancellationToken);

        Assert.IsType<NotFoundResult>(result.Result);
    }

    [Fact]
    public async Task Nearby_returns_the_sightings_around_the_requested_centre_without_caching()
    {
        Sighting stored = Sighting();
        sightingService
            .GetNearbyAsync(
                52.1,
                21.1,
                Arg.Is<IReadOnlyCollection<SightingStatus>>(statuses => statuses.Count == 0),
                Arg.Is<IReadOnlyCollection<SightingCriticality>>(criticalities => criticalities.Count == 0),
                Arg.Any<bool>(),
                Arg.Any<CancellationToken>())
            .Returns(SightingNearbyResult.Success([stored]));
        SightingsController controller = CreateController(Authenticated(Guid.NewGuid()));

        ActionResult<SightingListModel> result = await controller.Nearby(
            new NearbySightingsRequestModel { Latitude = 52.1, Longitude = 21.1 },
            cancellationToken);

        SightingListModel model = Assert.IsType<SightingListModel>(Assert.IsType<OkObjectResult>(result.Result).Value);
        Assert.Equal([stored.Id], model.Items.Select(item => item.Id));
        Assert.Equal("private, no-store", controller.Response.Headers.CacheControl.ToString());
    }

    [Fact]
    public async Task Nearby_marks_only_the_callers_sightings_as_mine()
    {
        Guid userId = Guid.NewGuid();
        Sighting own = Sighting(userId);
        Sighting foreign = Sighting();
        sightingService
            .GetNearbyAsync(
                Arg.Any<double>(),
                Arg.Any<double>(),
                Arg.Any<IReadOnlyCollection<SightingStatus>>(),
                Arg.Any<IReadOnlyCollection<SightingCriticality>>(),
                Arg.Any<bool>(),
                Arg.Any<CancellationToken>())
            .Returns(SightingNearbyResult.Success([own, foreign]));
        SightingsController controller = CreateController(Authenticated(userId));

        ActionResult<SightingListModel> result = await controller.Nearby(
            new NearbySightingsRequestModel { Latitude = 52.1, Longitude = 21.1 },
            cancellationToken);

        SightingListModel model = Assert.IsType<SightingListModel>(Assert.IsType<OkObjectResult>(result.Result).Value);
        Assert.Equal([true, false], model.Items.Select(item => item.IsMine));
    }

    [Fact]
    public async Task Nearby_returns_401_when_the_name_identifier_claim_is_missing()
    {
        SightingsController controller = CreateController(new ClaimsPrincipal(new ClaimsIdentity()));

        ActionResult<SightingListModel> result = await controller.Nearby(
            new NearbySightingsRequestModel { Latitude = 52.1, Longitude = 21.1 },
            cancellationToken);

        Assert.IsType<UnauthorizedResult>(result.Result);
        await sightingService.DidNotReceive().GetNearbyAsync(
            Arg.Any<double>(),
            Arg.Any<double>(),
            Arg.Any<IReadOnlyCollection<SightingStatus>>(),
            Arg.Any<IReadOnlyCollection<SightingCriticality>>(),
            Arg.Any<bool>(),
            Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task Nearby_passes_the_status_and_criticality_filters_to_the_service()
    {
        Sighting stored = Sighting();
        sightingService
            .GetNearbyAsync(
                Arg.Any<double>(),
                Arg.Any<double>(),
                Arg.Any<IReadOnlyCollection<SightingStatus>>(),
                Arg.Any<IReadOnlyCollection<SightingCriticality>>(),
                Arg.Any<bool>(),
                Arg.Any<CancellationToken>())
            .Returns(SightingNearbyResult.Success([stored]));
        SightingsController controller = CreateController(Authenticated(Guid.NewGuid()));

        ActionResult<SightingListModel> result = await controller.Nearby(
            new NearbySightingsRequestModel { Latitude = 52.1, Longitude = 21.1, Statuses = [1, 2], Criticalities = [3] },
            cancellationToken);

        Assert.IsType<OkObjectResult>(result.Result);
        await sightingService.Received(1).GetNearbyAsync(
            52.1,
            21.1,
            Arg.Is<IReadOnlyCollection<SightingStatus>>(statuses => statuses.SequenceEqual(new[] { SightingStatus.Spotted, SightingStatus.Caught })),
            Arg.Is<IReadOnlyCollection<SightingCriticality>>(criticalities => criticalities.SequenceEqual(new[] { SightingCriticality.Urgent })),
            false,
            Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task Nearby_returns_400_keyed_by_code_for_a_rejected_filter_value()
    {
        sightingService
            .GetNearbyAsync(
                Arg.Any<double>(),
                Arg.Any<double>(),
                Arg.Any<IReadOnlyCollection<SightingStatus>>(),
                Arg.Any<IReadOnlyCollection<SightingCriticality>>(),
                Arg.Any<bool>(),
                Arg.Any<CancellationToken>())
            .Returns(SightingNearbyResult.Failure(
            [
                new SightingError(SightingErrorCodes.InvalidFilterStatus, "status"),
                new SightingError(SightingErrorCodes.InvalidFilterCriticality, "criticality")
            ]));
        SightingsController controller = CreateController(Authenticated(Guid.NewGuid()));

        ActionResult<SightingListModel> result = await controller.Nearby(
            new NearbySightingsRequestModel { Latitude = 52.1, Longitude = 21.1, Statuses = [6], Criticalities = [9] },
            cancellationToken);

        ValidationProblemDetails problem = Assert.IsType<ValidationProblemDetails>(Assert.IsType<BadRequestObjectResult>(result.Result).Value);
        Assert.Equal(
            [SightingErrorCodes.InvalidFilterCriticality, SightingErrorCodes.InvalidFilterStatus],
            problem.Errors.Keys.Order(StringComparer.Ordinal));
        Assert.Equal("private, no-store", controller.Response.Headers.CacheControl.ToString());
    }

    [Fact]
    public async Task List_returns_the_page_with_its_total_count_without_caching()
    {
        Sighting stored = Sighting();
        sightingService
            .GetListPageAsync(Arg.Any<SightingListQuery>(), Arg.Any<bool>(), Arg.Any<CancellationToken>())
            .Returns(SightingListResult.Success(new SightingPage([stored], 31)));
        SightingsController controller = CreateController(Authenticated(Guid.NewGuid()));

        ActionResult<SightingPageModel> result = await controller.List(
            new SightingListRequestModel { Latitude = 52.1, Longitude = 21.1 },
            cancellationToken);

        SightingPageModel model = Assert.IsType<SightingPageModel>(Assert.IsType<OkObjectResult>(result.Result).Value);
        Assert.Equal([stored.Id], model.Items.Select(item => item.Id));
        Assert.Equal("Pidgey", model.Items[0].ReporterDisplayName);
        Assert.Equal(31, model.TotalCount);
        Assert.Equal("private, no-store", controller.Response.Headers.CacheControl.ToString());
    }

    [Fact]
    public async Task List_marks_only_the_callers_sightings_as_mine()
    {
        Guid userId = Guid.NewGuid();
        Sighting own = Sighting(userId);
        Sighting foreign = Sighting();
        sightingService
            .GetListPageAsync(Arg.Any<SightingListQuery>(), Arg.Any<bool>(), Arg.Any<CancellationToken>())
            .Returns(SightingListResult.Success(new SightingPage([foreign, own], 2)));
        SightingsController controller = CreateController(Authenticated(userId));

        ActionResult<SightingPageModel> result = await controller.List(
            new SightingListRequestModel { Latitude = 52.1, Longitude = 21.1 },
            cancellationToken);

        SightingPageModel model = Assert.IsType<SightingPageModel>(Assert.IsType<OkObjectResult>(result.Result).Value);
        Assert.Equal([false, true], model.Items.Select(item => item.IsMine));
    }

    [Fact]
    public async Task List_returns_401_when_the_name_identifier_claim_is_missing()
    {
        SightingsController controller = CreateController(new ClaimsPrincipal(new ClaimsIdentity()));

        ActionResult<SightingPageModel> result = await controller.List(
            new SightingListRequestModel { Latitude = 52.1, Longitude = 21.1 },
            cancellationToken);

        Assert.IsType<UnauthorizedResult>(result.Result);
        await sightingService.DidNotReceive().GetListPageAsync(Arg.Any<SightingListQuery>(), Arg.Any<bool>(), Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task List_passes_the_mapped_query_to_the_service()
    {
        sightingService
            .GetListPageAsync(Arg.Any<SightingListQuery>(), Arg.Any<bool>(), Arg.Any<CancellationToken>())
            .Returns(SightingListResult.Success(new SightingPage([], 0)));
        SightingsController controller = CreateController(Authenticated(Guid.NewGuid()));

        await controller.List(
            new SightingListRequestModel { Latitude = 52.1, Longitude = 21.1, Statuses = [6], Criticalities = [3], Page = 2, PageSize = 20 },
            cancellationToken);

        await sightingService.Received(1).GetListPageAsync(
            Arg.Is<SightingListQuery>(query =>
                query.Latitude == 52.1
                && query.Longitude == 21.1
                && query.Statuses.SequenceEqual(new[] { SightingStatus.Adopted })
                && query.Criticalities.SequenceEqual(new[] { SightingCriticality.Urgent })
                && query.Page == 2
                && query.PageSize == 20),
            false,
            Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task List_returns_400_keyed_by_code_for_rejected_values()
    {
        sightingService
            .GetListPageAsync(Arg.Any<SightingListQuery>(), Arg.Any<bool>(), Arg.Any<CancellationToken>())
            .Returns(SightingListResult.Failure(
            [
                new SightingError(SightingErrorCodes.InvalidPage, "page"),
                new SightingError(SightingErrorCodes.InvalidPageSize, "page size")
            ]));
        SightingsController controller = CreateController(Authenticated(Guid.NewGuid()));

        ActionResult<SightingPageModel> result = await controller.List(
            new SightingListRequestModel { Latitude = 52.1, Longitude = 21.1, Page = 0, PageSize = 15 },
            cancellationToken);

        ValidationProblemDetails problem = Assert.IsType<ValidationProblemDetails>(Assert.IsType<BadRequestObjectResult>(result.Result).Value);
        Assert.Equal(
            [SightingErrorCodes.InvalidPage, SightingErrorCodes.InvalidPageSize],
            problem.Errors.Keys.Order(StringComparer.Ordinal));
        Assert.Equal("private, no-store", controller.Response.Headers.CacheControl.ToString());
    }

    [Fact]
    public void List_request_defaults_to_the_first_page_of_the_default_size_with_no_filters()
    {
        SightingListRequestModel request = new() { Latitude = 52.1, Longitude = 21.1 };

        Assert.Equal(1, request.Page);
        Assert.Equal(SightingRules.ListDefaultPageSize, request.PageSize);
        Assert.Equal(10, request.PageSize);
        Assert.Empty(request.Statuses);
        Assert.Empty(request.Criticalities);
    }

    [Fact]
    public async Task Mine_returns_the_current_users_sightings_without_caching()
    {
        Guid userId = Guid.NewGuid();
        Sighting stored = Sighting();
        sightingService.GetMineAsync(userId, Arg.Any<CancellationToken>()).Returns([stored]);
        SightingsController controller = CreateController(Authenticated(userId));

        ActionResult<SightingListModel> result = await controller.Mine(cancellationToken);

        SightingListModel model = Assert.IsType<SightingListModel>(Assert.IsType<OkObjectResult>(result.Result).Value);
        Assert.Equal([stored.Id], model.Items.Select(item => item.Id));
        Assert.Equal("private, no-store", controller.Response.Headers.CacheControl.ToString());
    }

    [Fact]
    public async Task Mine_marks_the_reporters_own_sightings_as_mine()
    {
        Guid userId = Guid.NewGuid();
        sightingService.GetMineAsync(userId, Arg.Any<CancellationToken>()).Returns([Sighting(userId)]);
        SightingsController controller = CreateController(Authenticated(userId));

        ActionResult<SightingListModel> result = await controller.Mine(cancellationToken);

        SightingListModel model = Assert.IsType<SightingListModel>(Assert.IsType<OkObjectResult>(result.Result).Value);
        Assert.True(Assert.Single(model.Items).IsMine);
    }

    [Fact]
    public async Task Mine_returns_401_when_the_name_identifier_claim_is_missing()
    {
        SightingsController controller = CreateController(new ClaimsPrincipal(new ClaimsIdentity()));

        ActionResult<SightingListModel> result = await controller.Mine(cancellationToken);

        Assert.IsType<UnauthorizedResult>(result.Result);
        await sightingService.DidNotReceive().GetMineAsync(Arg.Any<Guid>(), Arg.Any<CancellationToken>());
    }

    [Fact]
    public void Sighting_model_exposes_no_email_or_remover_only_a_nullable_reporter_id_and_no_business_object_types()
    {
        PropertyInfo[] properties = typeof(SightingModel).GetProperties();

        Assert.DoesNotContain(properties, property => property.Name.Contains("Email", StringComparison.OrdinalIgnoreCase));
        Assert.Equal(typeof(Guid?), typeof(SightingModel).GetProperty(nameof(SightingModel.ReporterId))!.PropertyType);
        Assert.DoesNotContain(properties, property => property.Name.Contains("RemovedBy", StringComparison.OrdinalIgnoreCase));
        Assert.Equal(typeof(DateTime?), typeof(SightingModel).GetProperty(nameof(SightingModel.RemovedAt))!.PropertyType);
        Assert.DoesNotContain(properties, property => property.PropertyType.Assembly == typeof(Sighting).Assembly);
        Assert.Equal(typeof(int), typeof(SightingModel).GetProperty(nameof(SightingModel.Status))!.PropertyType);
        Assert.Equal(typeof(int), typeof(SightingModel).GetProperty(nameof(SightingModel.Criticality))!.PropertyType);
    }

    private SightingsController CreateController(ClaimsPrincipal user)
    {
        ProblemDetailsFactory problemDetailsFactory = Substitute.For<ProblemDetailsFactory>();
        problemDetailsFactory
            .CreateValidationProblemDetails(
                Arg.Any<HttpContext>(),
                Arg.Any<ModelStateDictionary>(),
                Arg.Any<int?>(),
                Arg.Any<string?>(),
                Arg.Any<string?>(),
                Arg.Any<string?>(),
                Arg.Any<string?>())
            .Returns(call => new ValidationProblemDetails(call.Arg<ModelStateDictionary>()) { Status = StatusCodes.Status400BadRequest });

        return new(sightingService, new CreateSightingRequestMapper(), new UpdateSightingRequestMapper(), new NearbySightingsRequestMapper(), new SightingListRequestMapper(), new SightingViewModelCreator(), NullLogger<SightingsController>.Instance)
        {
            ControllerContext = new ControllerContext { HttpContext = new DefaultHttpContext { User = user } },
            ProblemDetailsFactory = problemDetailsFactory
        };
    }

    private static CreateSightingRequestModel Request()
    {
        return new()
        {
            Name = "Grey",
            Description = "Limping near the fountain",
            Behaviour = "Cannot fly",
            Latitude = 52.2297,
            Longitude = 21.0122,
            Status = 2,
            Criticality = 3
        };
    }

    private static UpdateSightingRequestModel UpdateRequest()
    {
        return new()
        {
            Name = "Grey",
            Description = "Limping near the fountain",
            Behaviour = "Cannot fly",
            Status = 2,
            Criticality = 3,
            RemovePhoto = true
        };
    }

    private static Sighting Sighting(Guid? reporterId = null)
    {
        return new(
            Guid.NewGuid(),
            "Grey",
            "Limping near the fountain",
            "Cannot fly",
            52.2297,
            21.0122,
            SightingStatus.Caught,
            SightingCriticality.Urgent,
            reporterId ?? Guid.NewGuid(),
            "Pidgey",
            new DateTime(2026, 10, 11, 12, 0, 0, DateTimeKind.Utc));
    }

    private static ClaimsPrincipal Authenticated(Guid userId)
    {
        return new(new ClaimsIdentity([new Claim(ClaimTypes.NameIdentifier, userId.ToString())], "Bearer"));
    }

    private static ClaimsPrincipal Admin(Guid userId)
    {
        return new(new ClaimsIdentity([new Claim(ClaimTypes.NameIdentifier, userId.ToString()), new Claim(ClaimTypes.Role, RoleNames.Admin)], "Bearer"));
    }
}
