using PigeonWatch.BusinessObjects;
using PigeonWatch.WebApi.Models;

namespace PigeonWatch.WebApi.ViewModelCreators;

public interface ISightingViewModelCreator
{
    SightingModel Create(Sighting sighting, Guid currentUserId, bool currentUserIsAdmin, SightingEditPermissions? permissions);
    SightingListModel CreateList(IReadOnlyList<Sighting> sightings, Guid currentUserId, bool currentUserIsAdmin);
    SightingPageModel CreatePage(SightingPage page, Guid currentUserId, bool currentUserIsAdmin);
}
