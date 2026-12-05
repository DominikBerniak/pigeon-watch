using PigeonWatch.BusinessObjects;
using PigeonWatch.Data.Entities;

namespace PigeonWatch.Data.Mappers;

public class SightingMapper : ISightingMapper
{
    SightingEntity ISightingMapper.ToEntity(NewSighting sighting)
    {
        return new()
        {
            ReporterId = sighting.ReporterId,
            Name = sighting.Name,
            Description = sighting.Description,
            Behaviour = sighting.Behaviour,
            Latitude = sighting.Latitude,
            Longitude = sighting.Longitude,
            Status = sighting.Status,
            Criticality = sighting.Criticality,
            PhotoBlobName = sighting.PhotoBlobName
        };
    }

    Sighting ISightingMapper.ToSighting(SightingEntity entity, bool reporterBanned)
    {
        return new Sighting(
            entity.Id,
            entity.Name,
            entity.Description,
            entity.Behaviour,
            entity.Latitude,
            entity.Longitude,
            entity.Status,
            entity.Criticality,
            entity.ReporterId,
            entity.Reporter.DisplayName,
            DateTime.SpecifyKind(entity.CreateDate, DateTimeKind.Utc),
            entity.PhotoBlobName is not null,
            entity.RemovedAt is null ? null : DateTime.SpecifyKind(entity.RemovedAt.Value, DateTimeKind.Utc),
            reporterBanned);
    }
}
