import { HttpErrorResponse } from '@angular/common/http';
import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import type * as Leaflet from 'leaflet';
import { NEVER, Observable, map, of, throwError, timer } from 'rxjs';
import {
  ClientConfiguration,
  CurrentUser,
  GeneralConfiguration,
  PendingWarning,
} from '../../core/configuration/configuration.service';
import { GeoPoint } from '../../core/geolocation/geo-point';
import { GeolocationOutcome } from '../../core/geolocation/geolocation.service';
import { AdminMessage, AdminMessagePage, AdminThread } from '../../core/moderation/moderation-api';
import {
  AdminThreadListItem,
  AdminThreadPage,
  AdminUser,
  AdminUserListItem,
  AdminUserPage,
  BanRequest,
  UserBanHistoryItem,
  UserBanState,
} from '../../features/admin/admin.types';
import { UpdatedProfile } from '../../features/profile/profile-api';
import {
  Sighting,
  SightingComment,
  SightingCommentPage,
  SightingCriticality,
  SightingFilters,
  SightingList,
  SightingListRequest,
  SightingMessage,
  SightingMessagePage,
  SightingPage,
  SightingStatus,
  SightingThread,
  SightingThreadPage,
  SightingThreadStart,
} from '../../features/sightings/sighting.types';

export type SaveMode = 'success' | 'duplicate' | 'failure' | 'pending';
export type PasswordMode = 'success' | 'wrongCurrent' | 'pending';
export type MineMode = 'empty' | 'items' | 'itemsWithRemoved';
export type NearbyMode =
  | 'items'
  | 'empty'
  | 'failure'
  | 'pending'
  | 'itemsThenPending'
  | 'filtered'
  | 'itemsWithRemoved';
export type NextLocationMode = 'ok' | 'timeout' | 'pending';
export type GeolocationMode = 'ok' | 'denied' | 'timeoutThenNext' | NextLocationMode;
export type LeafletMode = 'tileless' | 'failure';
export type ListMode = 'items' | 'paged' | 'empty' | 'failure' | 'pending';
export type ListGeolocationMode = Exclude<GeolocationMode, 'timeoutThenNext'>;
export type DetailMode =
  | 'loaded'
  | 'loadedUnnamed'
  | 'loadedLongName'
  | 'loadedWithPhoto'
  | 'loadedOwn'
  | 'loadedRemoved'
  | 'loadedOwnRemoved'
  | 'loadedModerate'
  | 'loadedHiddenByBan'
  | 'notFound'
  | 'failure'
  | 'pending'
  | 'failureThenLoaded';
export type PhotoMode = 'image' | 'pending' | 'failure';
export type EditMode = 'editable' | 'locked' | 'notOwner' | 'removed';
export type CommentsMode = 'empty' | 'items' | 'failure' | 'pending';
export type AddCommentMode = 'success' | 'cooldown';
export type StartThreadMode = 'success' | 'failure' | 'pending';
export type OwnThreadMode = 'none' | 'existing';
export type InboxMode = 'items' | 'empty' | 'failure' | 'pending';
export type ThreadMessagesMode = 'items' | 'failure' | 'pending';
export type AdminThreadMode = 'none' | 'items' | 'warning' | 'failure';
export type ModerationThreadsMode = 'items' | 'more' | 'failure';
export type AdminUsersMode = 'loading' | 'list' | 'empty' | 'error';
export type AdminUserMode = 'active' | 'banned' | 'bannedPermanent' | 'adminTarget';

export interface ProfileModes {
  readonly group: 'profile';
  readonly save: SaveMode;
  readonly password: PasswordMode;
  readonly mine?: MineMode;
}

export interface NearbyMapModes {
  readonly group: 'nearbyMap';
  readonly nearby: NearbyMode;
  readonly geolocation: GeolocationMode;
  readonly leaflet: LeafletMode;
  readonly nextLocation?: NextLocationMode;
}

export interface SightingDetailModes {
  readonly group: 'sightingDetail';
  readonly detail: DetailMode;
  readonly leaflet: LeafletMode;
  readonly photo?: PhotoMode;
  readonly comments?: CommentsMode;
  readonly addComment?: AddCommentMode;
  readonly startThread?: StartThreadMode;
  readonly ownThread?: OwnThreadMode;
  readonly admin?: boolean;
}

export interface SightingEditModes {
  readonly group: 'sightingEdit';
  readonly edit: EditMode;
}

export interface SightingListModes {
  readonly group: 'sightingList';
  readonly list: ListMode;
  readonly geolocation: ListGeolocationMode;
  readonly thumbnail?: PhotoMode;
}

export interface MessagesModes {
  readonly group: 'messages';
  readonly inbox: InboxMode;
  readonly selected?: boolean;
  readonly thread?: ThreadMessagesMode;
  readonly removedSighting?: boolean;
  readonly admin?: AdminThreadMode;
  readonly adminSelected?: boolean;
  readonly moderation?: ModerationThreadsMode;
  readonly moderationSelected?: boolean;
}

export interface HeaderModes {
  readonly group: 'header';
  readonly unreadCount: number;
}

export interface WarningBannerModes {
  readonly group: 'warningBanner';
}

export interface AdminUsersModes {
  readonly group: 'adminUsers';
  readonly adminUsers: AdminUsersMode;
}

export interface AdminUserModes {
  readonly group: 'adminUser';
  readonly adminUser: AdminUserMode;
}

export type StubModes =
  | ProfileModes
  | NearbyMapModes
  | SightingDetailModes
  | SightingEditModes
  | SightingListModes
  | MessagesModes
  | HeaderModes
  | WarningBannerModes
  | AdminUsersModes
  | AdminUserModes;

type LeafletModule = typeof Leaflet;

export type LeafletLoader = () => Observable<LeafletModule & { default?: LeafletModule }>;

export const sinkUser: CurrentUser = {
  id: '1',
  email: 'jan@example.com',
  displayName: 'Jan K',
  roles: [],
};

export const sinkModeratedUserId = 'sink-member';

export const sinkPosition: GeoPoint = { latitude: 52.2297, longitude: 21.0122 };

const sinkLoadedAt = Date.now();
const minuteMilliseconds = 60_000;

function sinkSighting(
  id: string,
  name: string | null,
  criticality: SightingCriticality,
  offset: GeoPoint,
  ageMinutes: number,
  hasPhoto = false,
): Sighting {
  return {
    id,
    name,
    description: 'Grey pigeon sitting by the bus stop',
    behaviour: 'Does not fly away when approached',
    latitude: sinkPosition.latitude + offset.latitude,
    longitude: sinkPosition.longitude + offset.longitude,
    status: SightingStatus.spotted,
    criticality,
    reporterDisplayName: sinkUser.displayName,
    createdAt: new Date(sinkLoadedAt - ageMinutes * minuteMilliseconds).toISOString(),
    hasPhoto,
    reporterId: null,
    removedAt: null,
    isReporterBanned: false,
    isMine: false,
    editPermissions: null,
  };
}

export const sinkSightings: readonly Sighting[] = [
  sinkSighting(
    'sink-urgent',
    'Limpy',
    SightingCriticality.urgent,
    { latitude: 0.004, longitude: -0.006 },
    5,
  ),
  sinkSighting(
    'sink-needs-help-soon',
    'Limpy',
    SightingCriticality.needsHelpSoon,
    { latitude: -0.005, longitude: 0.008 },
    3 * 60,
  ),
  sinkSighting(
    'sink-monitor',
    'Fluffy',
    SightingCriticality.monitor,
    { latitude: 0.009, longitude: 0.012 },
    2 * 24 * 60,
    true,
  ),
  sinkSighting(
    'sink-unnamed',
    null,
    SightingCriticality.monitor,
    { latitude: -0.008, longitude: -0.013 },
    0,
  ),
];

export const sinkLongNameSighting: Sighting = sinkSighting(
  'sink-long-name',
  'Grey pigeon with a ruffled left wing from the bus stop on Marszalkowska Street',
  SightingCriticality.urgent,
  { latitude: 0.004, longitude: -0.006 },
  45,
);

const listCriticalities: readonly SightingCriticality[] = [
  SightingCriticality.urgent,
  SightingCriticality.urgent,
  SightingCriticality.urgent,
  SightingCriticality.needsHelpSoon,
  SightingCriticality.needsHelpSoon,
  SightingCriticality.needsHelpSoon,
  SightingCriticality.needsHelpSoon,
  SightingCriticality.monitor,
  SightingCriticality.monitor,
  SightingCriticality.monitor,
  SightingCriticality.monitor,
  SightingCriticality.monitor,
  SightingCriticality.monitor,
];

const listAgesMinutes: readonly number[] = [
  3 * 24 * 60,
  5 * 60,
  20,
  2 * 24 * 60,
  10 * 60,
  90,
  5,
  4 * 24 * 60,
  24 * 60,
  8 * 60,
  60,
  15,
  0,
];

export const sinkListSightings: readonly Sighting[] = listCriticalities.map((criticality, index) =>
  sinkSighting(
    `sink-list-${index + 1}`,
    index === 4 ? null : `Pigeon ${index + 1}`,
    criticality,
    { latitude: index * 0.001, longitude: -index * 0.001 },
    listAgesMinutes[index],
    index % 4 === 1,
  ),
);

export const sinkPhotoSighting: Sighting = {
  ...sinkSightings[0],
  id: 'sink-photo',
  hasPhoto: true,
};

const sinkPhotoSvg = [
  '<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="1200" viewBox="0 0 1600 1200">',
  '<rect width="1600" height="1200" fill="lightsteelblue"/>',
  '<ellipse cx="800" cy="720" rx="420" ry="300" fill="slategray"/>',
  '<circle cx="1080" cy="420" r="170" fill="slategray"/>',
  '<circle cx="1130" cy="390" r="24" fill="black"/>',
  '</svg>',
].join('');

export function sinkPhoto(): Blob {
  return new Blob([sinkPhotoSvg], { type: 'image/svg+xml' });
}

function sinkComment(index: number, overrides: Partial<SightingComment> = {}): SightingComment {
  return {
    id: `sink-comment-${index}`,
    text: `Still by the bus stop, update ${index}.`,
    authorDisplayName: 'Ola N',
    authorId: sinkModeratedUserId,
    createdAt: new Date(sinkLoadedAt - (index * 37 + 2) * minuteMilliseconds).toISOString(),
    editedAt: null,
    isDeleted: false,
    isMine: false,
    ...overrides,
  };
}

export const sinkCommentPageSize = 20;
export const sinkCommentTotal = 23;

export const sinkComments: readonly SightingComment[] = Array.from(
  { length: sinkCommentTotal },
  (_, index) => {
    switch (index) {
      case 0:
        return sinkComment(index, {
          text: 'Caught it with a towel.\nTaking it to the vet now.',
          authorDisplayName: sinkUser.displayName,
          authorId: sinkUser.id,
          isMine: true,
        });
      case 1:
        return sinkComment(index, {
          text: 'The left wing looks worse than yesterday.',
          editedAt: new Date(sinkLoadedAt - minuteMilliseconds).toISOString(),
        });
      case 2:
        return sinkComment(index, {
          text: null,
          authorDisplayName: null,
          isDeleted: true,
        });
      default:
        return sinkComment(index);
    }
  },
);

export const sinkCommentCooldownSeconds = 42;

export const sinkOwnSighting: Sighting = {
  ...sinkSightings[0],
  id: 'sink-own',
  isMine: true,
  editPermissions: {
    canEditDescription: true,
    allowedNextStatuses: [SightingStatus.caught, SightingStatus.notFound],
  },
};

const sinkRemovedAt = new Date(sinkLoadedAt - 30 * minuteMilliseconds).toISOString();

export const sinkRemovedSighting: Sighting = {
  ...sinkSightings[0],
  id: 'sink-removed',
  removedAt: sinkRemovedAt,
};

export const sinkModerateSighting: Sighting = {
  ...sinkSightings[0],
  id: 'sink-moderate',
  reporterDisplayName: 'Ola N',
  reporterId: sinkModeratedUserId,
};

export const sinkHiddenByBanSighting: Sighting = {
  ...sinkModerateSighting,
  id: 'sink-hidden-by-ban',
  isReporterBanned: true,
};

export const sinkOwnRemovedSighting: Sighting = {
  ...sinkOwnSighting,
  id: 'sink-own-removed',
  removedAt: sinkRemovedAt,
  editPermissions: null,
};

export const sinkRemovedListSighting: Sighting = {
  ...sinkSighting(
    'sink-removed-row',
    'Grey',
    SightingCriticality.needsHelpSoon,
    { latitude: -0.002, longitude: 0.003 },
    6 * 60,
  ),
  removedAt: sinkRemovedAt,
};

export const sinkEditableSighting: Sighting = {
  ...sinkOwnSighting,
  id: 'sink-edit',
  hasPhoto: true,
};

export const sinkLockedSighting: Sighting = {
  ...sinkOwnSighting,
  id: 'sink-edit-locked',
  editPermissions: {
    canEditDescription: false,
    allowedNextStatuses: [SightingStatus.caught, SightingStatus.notFound],
  },
};

export const sinkStartThreadTraceId = '00-sink-thread-start-01';

export const sinkContactThread: SightingThread = {
  id: 'sink-thread-contact',
  sightingId: sinkSightings[0].id,
  sightingName: sinkSightings[0].name,
  counterpartDisplayName: sinkSightings[0].reporterDisplayName,
  isOwner: false,
  lastMessageAt: new Date(sinkLoadedAt).toISOString(),
  hasUnread: false,
  isSightingRemoved: false,
};

export const sinkInboxPageSize = 20;
export const sinkInboxTotal = 23;

export const sinkThreads: readonly SightingThread[] = Array.from(
  { length: sinkInboxTotal },
  (_, index) => ({
    id: `sink-thread-${index + 1}`,
    sightingId: index === 0 ? sinkSightings[0].id : `sink-thread-sighting-${index + 1}`,
    sightingName: index === 1 ? null : index === 0 ? sinkSightings[0].name : `Pigeon ${index + 1}`,
    counterpartDisplayName: index % 3 === 0 ? 'Ola N' : `Helper ${index + 1}`,
    isOwner: index % 2 === 0,
    lastMessageAt: new Date(sinkLoadedAt - (index * 95 + 3) * minuteMilliseconds).toISOString(),
    hasUnread: index < 3,
    isSightingRemoved: false,
  }),
);

export const sinkPendingWarning: PendingWarning = {
  id: 'sink-admin-warning',
  text: 'Please keep your comments about other members civil.\nThis is your first warning.',
  createdAt: new Date(sinkLoadedAt - 40 * minuteMilliseconds).toISOString(),
};

function sinkAdminMessage(
  id: string,
  text: string,
  ageMinutes: number,
  overrides: Partial<AdminMessage> = {},
): AdminMessage {
  return {
    id,
    text,
    createdAt: new Date(sinkLoadedAt - ageMinutes * minuteMilliseconds).toISOString(),
    isFromAdmin: true,
    isWarning: false,
    acknowledgedAt: null,
    ...overrides,
  };
}

export const sinkAdminMessages: readonly AdminMessage[] = [
  sinkAdminMessage('sink-admin-reply', 'Understood, it will not happen again.', 10, {
    isFromAdmin: false,
  }),
  sinkAdminMessage('sink-admin-acknowledged', sinkPendingWarning.text, 40, {
    isWarning: true,
    acknowledgedAt: new Date(sinkLoadedAt - 12 * minuteMilliseconds).toISOString(),
  }),
  sinkAdminMessage(
    'sink-admin-hello',
    'Hello from the PigeonWatch admin. A member reported one of your comments.',
    60,
  ),
];

export const sinkAdminWarningMessages: readonly AdminMessage[] = [
  sinkAdminMessage(sinkPendingWarning.id, sinkPendingWarning.text, 40, { isWarning: true }),
  sinkAdminMessage(
    'sink-admin-hello',
    'Hello from the PigeonWatch admin. A member reported one of your comments.',
    60,
  ),
];

export const sinkAdminThread: AdminThread = {
  id: 'sink-admin-thread',
  lastMessageAt: sinkAdminMessages[0].createdAt,
  hasUnread: true,
  unacknowledgedWarningCount: 0,
};

export const sinkMessagePageSize = 20;
export const sinkMessageTotal = 25;

export const sinkMessages: readonly SightingMessage[] = Array.from(
  { length: sinkMessageTotal },
  (_, index) => {
    const isMine = index % 3 === 1;

    return {
      id: `sink-message-${index + 1}`,
      text:
        index === 0
          ? 'Thanks, I can be there in twenty minutes.\nIs it still under the bench?'
          : `Update ${sinkMessageTotal - index} about the pigeon.`,
      senderDisplayName: isMine ? sinkUser.displayName : sinkThreads[0].counterpartDisplayName,
      createdAt: new Date(sinkLoadedAt - (index * 17 + 1) * minuteMilliseconds).toISOString(),
      isMine,
    };
  },
);

const busyHoldMilliseconds = 30000;

const dayMilliseconds = 24 * 60 * minuteMilliseconds;

function sinkAdminUserItem(
  id: string,
  displayName: string,
  overrides: Partial<AdminUserListItem> = {},
): AdminUserListItem {
  return {
    id,
    displayName,
    isAdmin: false,
    isBanned: false,
    banEndsAt: null,
    warningCount: 0,
    ...overrides,
  };
}

export const sinkAdminUserItems: readonly AdminUserListItem[] = [
  sinkAdminUserItem('sink-admin', 'Ada Admin', { isAdmin: true }),
  sinkAdminUserItem(sinkModeratedUserId, 'Ola N', { warningCount: 2 }),
  sinkAdminUserItem('sink-banned', 'Piotr W', {
    isBanned: true,
    banEndsAt: new Date(sinkLoadedAt + 7 * dayMilliseconds).toISOString(),
    warningCount: 3,
  }),
  sinkAdminUserItem('sink-banned-permanent', 'Marek Z', { isBanned: true, warningCount: 5 }),
  sinkAdminUserItem('sink-quiet', 'Ewa B'),
];

function sinkAdminThreadItem(
  userId: string,
  displayName: string,
  ageMinutes: number,
  hasUnread: boolean,
): AdminThreadListItem {
  return {
    userId,
    displayName,
    lastMessageAt: new Date(sinkLoadedAt - ageMinutes * minuteMilliseconds).toISOString(),
    hasUnread,
  };
}

export const sinkAdminThreadItems: readonly AdminThreadListItem[] = [
  sinkAdminThreadItem(sinkModeratedUserId, 'Ola N', 10, false),
  sinkAdminThreadItem('sink-banned', 'Piotr W', 90, true),
  sinkAdminThreadItem('sink-quiet', 'Ewa B', 3 * 24 * 60, false),
];

export const sinkModerationThreadTotal = 25;

export const sinkBanReason = 'Repeated offensive comments on sightings.';

const sinkBannedAt = new Date(sinkLoadedAt - dayMilliseconds).toISOString();
const sinkBanEndsAt = new Date(sinkLoadedAt + 7 * dayMilliseconds).toISOString();

const sinkLiftedBan: UserBanHistoryItem = {
  id: 'sink-ban-lifted',
  bannedAt: new Date(sinkLoadedAt - 40 * dayMilliseconds).toISOString(),
  endsAt: new Date(sinkLoadedAt - 33 * dayMilliseconds).toISOString(),
  reason: 'Spam in comments.',
  liftedAt: new Date(sinkLoadedAt - 35 * dayMilliseconds).toISOString(),
};

export const sinkModeratedUser: AdminUser = {
  id: sinkModeratedUserId,
  displayName: 'Ola N',
  createdAt: new Date(sinkLoadedAt - 90 * dayMilliseconds).toISOString(),
  isAdmin: false,
  activeBan: null,
  bans: [sinkLiftedBan],
  warningCount: 2,
  unacknowledgedWarningCount: 1,
};

function bannedUser(endsAt: string | null): AdminUser {
  return {
    ...sinkModeratedUser,
    activeBan: { isBanned: true, endsAt, reason: sinkBanReason, bannedAt: sinkBannedAt },
    bans: [
      { id: 'sink-ban-active', bannedAt: sinkBannedAt, endsAt, reason: sinkBanReason, liftedAt: null },
      sinkLiftedBan,
    ],
  };
}

export const sinkAdminTargetUser: AdminUser = {
  ...sinkModeratedUser,
  id: 'sink-admin',
  displayName: 'Ada Admin',
  isAdmin: true,
  bans: [],
  warningCount: 0,
  unacknowledgedWarningCount: 0,
};

function moderatedUser(mode: AdminUserMode): AdminUser {
  switch (mode) {
    case 'banned':
      return bannedUser(sinkBanEndsAt);
    case 'bannedPermanent':
      return bannedUser(null);
    case 'adminTarget':
      return sinkAdminTargetUser;
    default:
      return sinkModeratedUser;
  }
}

function editedSighting(mode: EditMode): Sighting {
  switch (mode) {
    case 'locked':
      return sinkLockedSighting;
    case 'notOwner':
      return sinkSightings[0];
    case 'removed':
      return sinkOwnRemovedSighting;
    default:
      return sinkEditableSighting;
  }
}

function badRequest(errors: Record<string, string[]>): HttpErrorResponse {
  return new HttpErrorResponse({ status: 400, error: { status: 400, errors } });
}

function matches(sighting: Sighting, filters?: SightingFilters): boolean {
  const statuses = filters?.statuses ?? [];
  const criticalities = filters?.criticalities ?? [];

  return (
    (statuses.length === 0 || statuses.includes(sighting.status)) &&
    (criticalities.length === 0 || criticalities.includes(sighting.criticality))
  );
}

function outcomeOf(
  mode: Exclude<GeolocationMode, 'timeoutThenNext'>,
): Observable<GeolocationOutcome> {
  switch (mode) {
    case 'ok':
      return of({ status: 'ok', ...sinkPosition });
    case 'timeout':
      return of({ status: 'timeout' });
    case 'pending':
      return NEVER;
    default:
      return of({ status: 'denied' });
  }
}

export function tilelessLeaflet(
  module: LeafletModule & { default?: LeafletModule },
): LeafletModule {
  const leaflet = module.default ?? module;
  const tileLayer = (_urlTemplate: string, options?: Leaflet.TileLayerOptions): Leaflet.TileLayer =>
    leaflet.gridLayer(options) as Leaflet.TileLayer;
  const stillMap = (element: string | HTMLElement, options?: Leaflet.MapOptions): Leaflet.Map =>
    leaflet.map(element, { ...options, zoomAnimation: false });

  return {
    ...leaflet,
    map: stillMap,
    tileLayer: Object.assign(tileLayer, { wms: leaflet.tileLayer.wms }),
  };
}

@Injectable()
export class CellStubs {
  private readonly destroyRef = inject(DestroyRef);
  private modes: () => StubModes = () => ({
    group: 'profile',
    save: 'success',
    password: 'success',
  });
  private readonly chosenNextLocation = signal<NextLocationMode | null>(null);
  private nearbyRequests = 0;
  private locationRequests = 0;
  private detailRequests = 0;

  readonly session = {
    currentUser: signal<CurrentUser | null>(sinkUser).asReadonly(),
    isAdmin: computed(() => {
      const modes = this.modes();

      return (
        (modes.group === 'sightingDetail' && modes.admin === true) ||
        (modes.group === 'messages' && modes.moderation !== undefined) ||
        modes.group === 'adminUsers' ||
        modes.group === 'adminUser'
      );
    }),
    changePassword: (): Observable<void> => this.passwordResult(),
  };
  private readonly warningAcknowledged = signal(false);
  readonly configuration = {
    clientConfig: signal<ClientConfiguration | null>(null),
    generalConfig: computed<GeneralConfiguration | null>(() => ({
      currentUser: sinkUser,
      pendingWarning:
        this.modes().group === 'warningBanner' && !this.warningAcknowledged()
          ? sinkPendingWarning
          : null,
    })),
    loadGeneral: (): Observable<GeneralConfiguration> => {
      this.warningAcknowledged.set(true);

      return of({ currentUser: sinkUser, pendingWarning: null });
    },
  };
  readonly profileApi = {
    updateDisplayName: (displayName: string): Observable<UpdatedProfile> =>
      this.saveResult(displayName),
  };
  readonly sightingsApi = {
    mine: (): Observable<SightingList> => this.mineResult(),
    nearby: (_centre: GeoPoint, filters?: SightingFilters): Observable<SightingList> =>
      this.nearbyResult(filters),
    get: (): Observable<Sighting> => this.detailResult(),
    update: (): Observable<Sighting> => this.detailResult(),
    remove: (): Observable<Sighting> => this.moderationResult(true),
    restore: (): Observable<Sighting> => this.moderationResult(false),
    photo: (): Observable<Blob> => this.photoResult(),
    photoThumbnail: (): Observable<Blob> => this.thumbnailResult(),
    list: (request: SightingListRequest): Observable<SightingPage> => this.listResult(request),
    comments: (_sightingId: string, page: number): Observable<SightingCommentPage> =>
      this.commentsResult(page),
    addComment: (_sightingId: string, text: string): Observable<SightingComment> =>
      this.addCommentResult(text),
    editComment: (_sightingId: string, commentId: string, text: string): Observable<SightingComment> =>
      of({
        ...(sinkComments.find((comment) => comment.id === commentId) ?? sinkComment(0)),
        id: commentId,
        text,
        editedAt: new Date().toISOString(),
      }),
    deleteComment: (_sightingId: string, commentId: string): Observable<SightingComment> =>
      of(
        sinkComment(0, {
          id: commentId,
          text: null,
          authorDisplayName: null,
          isDeleted: true,
        }),
      ),
    threads: (): Observable<SightingThreadPage> => this.ownThreadResult(),
    startThread: (_sightingId: string, text: string): Observable<SightingThreadStart> =>
      this.startThreadResult(text),
    inbox: (page: number): Observable<SightingThreadPage> => this.inboxResult(page),
    threadMessages: (
      _sightingId: string,
      _threadId: string,
      page: number,
    ): Observable<SightingMessagePage> => this.threadMessagesResult(page),
    sendMessage: (_sightingId: string, _threadId: string, text: string): Observable<SightingMessage> =>
      of(this.newMessage(text)),
    markThreadRead: (): Observable<void> => of(undefined),
  };
  readonly moderationApi = {
    thread: (): Observable<AdminThread> => this.adminThreadResult(),
    messages: (page: number): Observable<AdminMessagePage> => this.adminMessagesResult(page),
    reply: (text: string): Observable<AdminMessage> =>
      of(
        sinkAdminMessage(`sink-admin-new-${Date.now()}`, text, 0, {
          isFromAdmin: false,
          createdAt: new Date().toISOString(),
        }),
      ),
    markRead: (): Observable<void> => of(undefined),
    acknowledge: (messageId: string): Observable<AdminMessage> =>
      of({
        ...(sinkAdminWarningMessages.find((message) => message.id === messageId) ??
          sinkAdminWarningMessages[0]),
        id: messageId,
        acknowledgedAt: new Date().toISOString(),
      }),
  };
  readonly adminApi = {
    searchUsers: (query: string, page: number, pageSize: number): Observable<AdminUserPage> =>
      this.adminUsersResult(query, page, pageSize),
    threads: (): Observable<AdminThreadPage> => this.adminThreadsResult(),
    user: (): Observable<AdminUser> => this.adminUserResult(),
    ban: (_userId: string, request: BanRequest): Observable<UserBanState> =>
      of({
        isBanned: true,
        endsAt: request.endsAt ?? null,
        reason: request.reason,
        bannedAt: new Date().toISOString(),
      }),
    unban: (): Observable<UserBanState> =>
      of({ isBanned: false, endsAt: null, reason: null, bannedAt: null }),
    messages: (_userId: string, page: number): Observable<AdminMessagePage> =>
      of(adminPage(sinkAdminMessages, page)),
    postMessage: (_userId: string, text: string, isWarning: boolean): Observable<AdminMessage> =>
      of(
        sinkAdminMessage(`sink-admin-sent-${Date.now()}`, text, 0, {
          isWarning,
          createdAt: new Date().toISOString(),
        }),
      ),
    markRead: (): Observable<void> => of(undefined),
  };
  readonly unreadCount = {
    count: signal(0).asReadonly(),
    refresh: (): void => undefined,
  };
  readonly geolocation = {
    currentPosition: (): Observable<GeolocationOutcome> => this.positionResult(),
  };

  readonly nextLocation = computed<NextLocationMode>(() => {
    const modes = this.modes();

    return (
      this.chosenNextLocation() ?? (modes.group === 'nearbyMap' ? modes.nextLocation : null) ?? 'ok'
    );
  });

  follow(modes: () => StubModes): void {
    this.modes = modes;
  }

  chooseNextLocation(mode: NextLocationMode): void {
    this.chosenNextLocation.set(mode);
  }

  route(parent: ActivatedRoute): ActivatedRoute {
    const modes = this.modes();

    if (modes.group === 'adminUser') {
      const params = convertToParamMap({ id: moderatedUser(modes.adminUser).id });

      return Object.create(parent, { paramMap: { value: of(params) } }) as ActivatedRoute;
    }

    if (
      modes.group !== 'messages' ||
      (!modes.selected && !modes.adminSelected && !modes.moderationSelected)
    ) {
      return parent;
    }

    const params = convertToParamMap(
      modes.moderationSelected
        ? { adminUserId: sinkModeratedUserId }
        : modes.adminSelected
          ? { admin: 'admin' }
          : { sightingId: sinkThreads[0].sightingId, threadId: sinkThreads[0].id },
    );

    return Object.create(parent, { paramMap: { value: of(params) } }) as ActivatedRoute;
  }

  leafletLoader(load: LeafletLoader): LeafletLoader {
    return () => {
      const modes = this.modes();
      const failing =
        (modes.group === 'nearbyMap' || modes.group === 'sightingDetail') &&
        modes.leaflet === 'failure';

      if (failing) return throwError(() => new Error('Leaflet stubbed to fail'));

      return load().pipe(map(tilelessLeaflet));
    };
  }

  private saveResult(displayName: string): Observable<UpdatedProfile> {
    const modes = this.modes();

    switch (modes.group === 'profile' ? modes.save : 'success') {
      case 'duplicate':
        return throwError(() => badRequest({ DuplicateDisplayName: ['Display name is taken.'] }));
      case 'failure':
        return throwError(() => new HttpErrorResponse({ status: 500 }));
      case 'pending':
        return NEVER;
      default:
        return of({ email: sinkUser.email, displayName });
    }
  }

  private passwordResult(): Observable<void> {
    const modes = this.modes();

    switch (modes.group === 'profile' ? modes.password : 'success') {
      case 'wrongCurrent':
        return throwError(() => badRequest({ PasswordMismatch: ['Incorrect password.'] }));
      case 'pending':
        return timer(busyHoldMilliseconds).pipe(
          map((): void => undefined),
          takeUntilDestroyed(this.destroyRef),
        );
      default:
        return of(undefined);
    }
  }

  private mineResult(): Observable<SightingList> {
    const modes = this.modes();

    switch (modes.group === 'profile' ? modes.mine : 'empty') {
      case 'items':
        return of({ items: [...sinkSightings] });
      case 'itemsWithRemoved':
        return of({ items: [sinkRemovedListSighting, ...sinkSightings] });
      default:
        return of({ items: [] });
    }
  }

  private nearbyResult(filters?: SightingFilters): Observable<SightingList> {
    const modes = this.modes();
    const firstRequest = this.nearbyRequests++ === 0;

    switch (modes.group === 'nearbyMap' ? modes.nearby : 'empty') {
      case 'items':
        return of({ items: [...sinkSightings] });
      case 'itemsThenPending':
        return firstRequest ? of({ items: [...sinkSightings] }) : NEVER;
      case 'failure':
        return throwError(() => new HttpErrorResponse({ status: 500 }));
      case 'pending':
        return NEVER;
      case 'filtered':
        return of({ items: sinkSightings.filter((sighting) => matches(sighting, filters)) });
      case 'itemsWithRemoved':
        return of({ items: [...sinkSightings, sinkRemovedListSighting] });
      default:
        return of({ items: [] });
    }
  }

  private listResult(request: SightingListRequest): Observable<SightingPage> {
    const modes = this.modes();
    const mode = modes.group === 'sightingList' ? modes.list : 'empty';

    switch (mode) {
      case 'failure':
        return throwError(() => new HttpErrorResponse({ status: 500 }));
      case 'pending':
        return NEVER;
      case 'empty':
        return of({ items: [], totalCount: 0 });
      default: {
        const source = mode === 'paged' ? sinkListSightings : sinkSightings;
        const matching = source.filter((sighting) => matches(sighting, request));
        const start = (request.page - 1) * request.pageSize;

        return of({
          items: matching.slice(start, start + request.pageSize),
          totalCount: matching.length,
        });
      }
    }
  }

  private detailResult(): Observable<Sighting> {
    const modes = this.modes();

    if (modes.group === 'sightingEdit') return of(editedSighting(modes.edit));
    const firstRequest = this.detailRequests++ === 0;

    switch (modes.group === 'sightingDetail' ? modes.detail : 'loaded') {
      case 'loadedUnnamed':
        return of(sinkSightings[3]);
      case 'loadedLongName':
        return of(sinkLongNameSighting);
      case 'loadedWithPhoto':
        return of(sinkPhotoSighting);
      case 'loadedOwn':
        return of(sinkOwnSighting);
      case 'loadedRemoved':
        return of(sinkRemovedSighting);
      case 'loadedOwnRemoved':
        return of(sinkOwnRemovedSighting);
      case 'loadedModerate':
        return of(sinkModerateSighting);
      case 'loadedHiddenByBan':
        return of(sinkHiddenByBanSighting);
      case 'notFound':
        return throwError(() => new HttpErrorResponse({ status: 404 }));
      case 'failure':
        return throwError(() => new HttpErrorResponse({ status: 500 }));
      case 'pending':
        return NEVER;
      case 'failureThenLoaded':
        return firstRequest
          ? throwError(() => new HttpErrorResponse({ status: 500 }))
          : of(sinkSightings[0]);
      default:
        return of(sinkSightings[0]);
    }
  }

  private moderationResult(removed: boolean): Observable<Sighting> {
    const modes = this.modes();
    const shown =
      modes.group === 'sightingDetail' && modes.detail === 'loadedRemoved'
        ? sinkRemovedSighting
        : sinkSightings[0];

    return of({ ...shown, removedAt: removed ? new Date().toISOString() : null });
  }

  private photoResult(): Observable<Blob> {
    const modes = this.modes();

    switch (modes.group === 'sightingDetail' ? (modes.photo ?? 'image') : 'image') {
      case 'pending':
        return NEVER;
      case 'failure':
        return throwError(() => new HttpErrorResponse({ status: 500 }));
      default:
        return of(sinkPhoto());
    }
  }

  private commentsResult(page: number): Observable<SightingCommentPage> {
    const modes = this.modes();

    switch (modes.group === 'sightingDetail' ? (modes.comments ?? 'empty') : 'empty') {
      case 'items': {
        const start = (page - 1) * sinkCommentPageSize;

        return of({
          items: sinkComments.slice(start, start + sinkCommentPageSize),
          totalCount: sinkComments.length,
        });
      }
      case 'failure':
        return throwError(() => new HttpErrorResponse({ status: 500 }));
      case 'pending':
        return NEVER;
      default:
        return of({ items: [], totalCount: 0 });
    }
  }

  private addCommentResult(text: string): Observable<SightingComment> {
    const modes = this.modes();

    if (modes.group === 'sightingDetail' && modes.addComment === 'cooldown') {
      return throwError(
        () =>
          new HttpErrorResponse({
            status: 400,
            error: {
              status: 400,
              errors: { CooldownActive: ['Wait before posting another comment.'] },
              retryAfterSeconds: sinkCommentCooldownSeconds,
            },
          }),
      );
    }

    return of(
      sinkComment(0, {
        id: `sink-comment-new-${Date.now()}`,
        text,
        authorDisplayName: sinkUser.displayName,
        createdAt: new Date().toISOString(),
        isMine: true,
      }),
    );
  }

  private startThreadResult(text: string): Observable<SightingThreadStart> {
    const modes = this.modes();

    switch (modes.group === 'sightingDetail' ? (modes.startThread ?? 'success') : 'success') {
      case 'failure':
        return throwError(
          () =>
            new HttpErrorResponse({ status: 500, error: { traceId: sinkStartThreadTraceId } }),
        );
      case 'pending':
        return NEVER;
      default:
        return of({ thread: sinkContactThread, message: this.newMessage(text) });
    }
  }

  private ownThreadResult(): Observable<SightingThreadPage> {
    const modes = this.modes();

    if (modes.group === 'sightingDetail' && modes.ownThread === 'existing') {
      return of({ items: [sinkContactThread], totalCount: 1 });
    }

    return of({ items: [], totalCount: 0 });
  }

  private inboxResult(page: number): Observable<SightingThreadPage> {
    const modes = this.modes();

    switch (modes.group === 'messages' ? modes.inbox : 'empty') {
      case 'items': {
        const start = (page - 1) * sinkInboxPageSize;
        const removedSighting = modes.group === 'messages' && modes.removedSighting === true;

        return of({
          items: sinkThreads
            .slice(start, start + sinkInboxPageSize)
            .map((thread) =>
              removedSighting && thread.id === sinkThreads[0].id
                ? { ...thread, isSightingRemoved: true }
                : thread,
            ),
          totalCount: sinkThreads.length,
        });
      }
      case 'failure':
        return throwError(() => new HttpErrorResponse({ status: 500 }));
      case 'pending':
        return NEVER;
      default:
        return of({ items: [], totalCount: 0 });
    }
  }

  private threadMessagesResult(page: number): Observable<SightingMessagePage> {
    const modes = this.modes();

    switch (modes.group === 'messages' ? (modes.thread ?? 'items') : 'items') {
      case 'failure':
        return throwError(() => new HttpErrorResponse({ status: 500 }));
      case 'pending':
        return NEVER;
      default: {
        const start = (page - 1) * sinkMessagePageSize;

        return of({
          items: sinkMessages.slice(start, start + sinkMessagePageSize),
          totalCount: sinkMessages.length,
        });
      }
    }
  }

  private adminThreadResult(): Observable<AdminThread> {
    const modes = this.modes();
    const mode = modes.group === 'messages' ? (modes.admin ?? 'none') : 'none';

    if (mode === 'none') return throwError(() => new HttpErrorResponse({ status: 404 }));

    return of(sinkAdminThread);
  }

  private adminMessagesResult(page: number): Observable<AdminMessagePage> {
    const modes = this.modes();

    switch (modes.group === 'messages' ? (modes.admin ?? 'none') : 'none') {
      case 'items':
        return of(adminPage(sinkAdminMessages, page));
      case 'warning':
        return of(adminPage(sinkAdminWarningMessages, page));
      case 'failure':
        return throwError(() => new HttpErrorResponse({ status: 500 }));
      default:
        return throwError(() => new HttpErrorResponse({ status: 404 }));
    }
  }

  private newMessage(text: string): SightingMessage {
    return {
      id: `sink-message-new-${Date.now()}`,
      text,
      senderDisplayName: sinkUser.displayName,
      createdAt: new Date().toISOString(),
      isMine: true,
    };
  }

  private adminUsersResult(
    query: string,
    page: number,
    pageSize: number,
  ): Observable<AdminUserPage> {
    const modes = this.modes();

    switch (modes.group === 'adminUsers' ? modes.adminUsers : 'empty') {
      case 'loading':
        return NEVER;
      case 'error':
        return throwError(() => new HttpErrorResponse({ status: 500 }));
      case 'list': {
        const needle = query.toLowerCase();
        const matching = sinkAdminUserItems.filter((user) =>
          user.displayName.toLowerCase().includes(needle),
        );

        const start = (page - 1) * pageSize;

        return of({
          items: matching.slice(start, start + pageSize),
          totalCount: matching.length,
        });
      }
      default:
        return of({ items: [], totalCount: 0 });
    }
  }

  private adminThreadsResult(): Observable<AdminThreadPage> {
    const modes = this.modes();

    if (modes.group === 'messages') return this.moderationThreadsResult(modes.moderation);

    switch (modes.group === 'adminUsers' ? modes.adminUsers : 'empty') {
      case 'loading':
        return NEVER;
      case 'error':
        return throwError(() => new HttpErrorResponse({ status: 500 }));
      case 'list':
        return of({ items: [...sinkAdminThreadItems], totalCount: sinkAdminThreadItems.length });
      default:
        return of({ items: [], totalCount: 0 });
    }
  }

  private moderationThreadsResult(
    mode: ModerationThreadsMode | undefined,
  ): Observable<AdminThreadPage> {
    switch (mode) {
      case 'items':
        return of({ items: [...sinkAdminThreadItems], totalCount: sinkAdminThreadItems.length });
      case 'more':
        return of({ items: [...sinkAdminThreadItems], totalCount: sinkModerationThreadTotal });
      case 'failure':
        return throwError(() => new HttpErrorResponse({ status: 500 }));
      default:
        return of({ items: [], totalCount: 0 });
    }
  }

  private adminUserResult(): Observable<AdminUser> {
    const modes = this.modes();

    return of(moderatedUser(modes.group === 'adminUser' ? modes.adminUser : 'active'));
  }

  private thumbnailResult(): Observable<Blob> {
    const modes = this.modes();

    switch (modes.group === 'sightingList' ? (modes.thumbnail ?? 'image') : 'image') {
      case 'pending':
        return NEVER;
      case 'failure':
        return throwError(() => new HttpErrorResponse({ status: 500 }));
      default:
        return of(sinkPhoto());
    }
  }

  private positionResult(): Observable<GeolocationOutcome> {
    const modes = this.modes();
    if (modes.group === 'sightingList') return outcomeOf(modes.geolocation);

    const mode = modes.group === 'nearbyMap' ? modes.geolocation : 'denied';
    const firstRequest = this.locationRequests++ === 0;

    if (mode !== 'timeoutThenNext') return outcomeOf(mode);

    return outcomeOf(firstRequest ? 'timeout' : this.nextLocation());
  }
}

function adminPage(messages: readonly AdminMessage[], page: number): AdminMessagePage {
  return { items: page === 1 ? [...messages] : [], totalCount: messages.length };
}
