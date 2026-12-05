import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { DebugElement } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { Location } from '@angular/common';
import { Navigation, Router, RouterLink, provideRouter } from '@angular/router';
import { NEVER, Observable, Subject, isObservable, of, throwError } from 'rxjs';
import { GeoPoint } from '../../../core/geolocation/geo-point';
import {
  GeolocationOutcome,
  GeolocationService,
} from '../../../core/geolocation/geolocation.service';
import { nearbyMapZoom, neutralMapView } from '../../../shared/map/map-config';
import { MapView } from '../../../shared/map/map-view/map-view';
import { MapViewStub } from '../../../shared/map/testing/map-view-stub';
import {
  Sighting,
  SightingCriticality,
  SightingFilters,
  SightingList,
  SightingStatus,
} from '../sighting.types';
import { SightingsApi } from '../sightings-api';
import { SightingFilterRow } from '../shared/sighting-filters/sighting-filters';
import { NearbyMapPage } from './nearby-map-page';

const warsaw: GeoPoint = { latitude: 52.2297, longitude: 21.0122 };
const krakow: GeoPoint = { latitude: 50.0614, longitude: 19.9366 };
const noFilters: SightingFilters = { statuses: [], criticalities: [] };
const urgentOnly: SightingFilters = { statuses: [], criticalities: [SightingCriticality.urgent] };

const hint =
  'We couldn\'t get your location. Move the map to your area and tap "Search this area".';

const named: Sighting = {
  id: 'sighting-1',
  name: 'Limpy',
  description: 'Grey pigeon',
  behaviour: 'Cannot fly',
  latitude: 52.23,
  longitude: 21.01,
  status: SightingStatus.caught,
  criticality: SightingCriticality.urgent,
  reporterDisplayName: 'Jan K',
  createdAt: '2026-10-11T12:00:00Z',
  hasPhoto: false,
  reporterId: null,
  removedAt: null,
  isReporterBanned: false,
  isMine: false,
  editPermissions: null,
};

const unnamed: Sighting = {
  ...named,
  id: 'sighting-2',
  name: null,
  status: SightingStatus.spotted,
  criticality: SightingCriticality.monitor,
};

describe('NearbyMapPage', () => {
  let currentPosition: ReturnType<
    typeof vi.fn<(highAccuracy: boolean) => Observable<GeolocationOutcome>>
  >;
  let nearby: ReturnType<
    typeof vi.fn<(centre: GeoPoint, filters?: SightingFilters) => Observable<SightingList>>
  >;
  let fixture: ComponentFixture<NearbyMapPage>;

  async function render(
    outcome: GeolocationOutcome | Observable<GeolocationOutcome>,
    result: Observable<SightingList> = of({ items: [named, unnamed] }),
    navigationState?: unknown,
  ): Promise<void> {
    const position = isObservable(outcome) ? outcome : of(outcome);

    currentPosition = vi.fn<(highAccuracy: boolean) => Observable<GeolocationOutcome>>(
      () => position,
    );
    nearby = vi.fn<(centre: GeoPoint, filters?: SightingFilters) => Observable<SightingList>>(
      () => result,
    );
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: GeolocationService, useValue: { currentPosition } },
        { provide: SightingsApi, useValue: { nearby } },
      ],
    });
    TestBed.overrideComponent(NearbyMapPage, {
      remove: { imports: [MapView] },
      add: { imports: [MapViewStub] },
    });

    if (navigationState !== undefined) {
      vi.spyOn(TestBed.inject(Router), 'currentNavigation').mockReturnValue({
        extras: { state: navigationState },
      } as unknown as Navigation);
    }

    fixture = TestBed.createComponent(NearbyMapPage);
    await fixture.whenStable();
  }

  async function settle(): Promise<void> {
    await fixture.whenStable();
    fixture.detectChanges();
    await fixture.whenStable();
  }

  async function zoomTo(zoom: number): Promise<void> {
    map().zoomChange.emit(zoom);
    await settle();
  }

  async function failMap(failed: boolean): Promise<void> {
    map().loadFailed.emit(failed);
    await settle();
  }

  function root(): HTMLElement {
    return fixture.nativeElement as HTMLElement;
  }

  function map(): MapViewStub {
    return fixture.debugElement.query(By.directive(MapViewStub)).componentInstance as MapViewStub;
  }

  function findButton(label: string): HTMLButtonElement | undefined {
    return [...root().querySelectorAll<HTMLButtonElement>('button')].find(
      (candidate) => candidate.textContent?.trim() === label,
    );
  }

  function button(label: string): HTMLButtonElement {
    const match = findButton(label);

    if (!match) throw new Error(`No button "${label}"`);

    return match;
  }

  function buttonDebug(label: string): DebugElement {
    const match = fixture.debugElement
      .queryAll(By.css('button'))
      .find((candidate) => candidate.nativeElement.textContent?.trim() === label);

    if (!match) throw new Error(`No button "${label}"`);

    return match;
  }

  function text(selector: string): string | undefined {
    return root().querySelector(selector)?.textContent?.trim();
  }

  function statusElement(): HTMLElement {
    const element = root().querySelector<HTMLElement>('[role="status"]');

    if (!element) throw new Error('No status element');

    return element;
  }

  function status(): string {
    return statusElement().textContent?.trim() ?? '';
  }

  function heading(): string | undefined {
    return text('h1');
  }

  function filterRow(): SightingFilterRow {
    return fixture.debugElement.query(By.directive(SightingFilterRow))
      .componentInstance as SightingFilterRow;
  }

  async function applyFilters(filters: SightingFilters): Promise<void> {
    filterRow().filtersChange.emit(filters);
    await settle();
  }

  it('asks for a low-accuracy position and queries once at that centre when it is known', async () => {
    await render({ status: 'ok', ...warsaw });

    expect(currentPosition).toHaveBeenCalledExactlyOnceWith(false);
    expect(nearby).toHaveBeenCalledExactlyOnceWith(warsaw, noFilters);
    expect(map().center()).toEqual(warsaw);
    expect(map().zoom()).toBe(nearbyMapZoom);
    expect(root().querySelector('app-alert')).toBeNull();
  });

  it('shows a marker per sighting named with its criticality and no popup content', async () => {
    await render({ status: 'ok', ...warsaw });

    expect(map().markers()).toEqual([
      {
        id: 'sighting-1',
        latitude: 52.23,
        longitude: 21.01,
        kind: 'urgent',
        label: 'Limpy, Urgent',
      },
      {
        id: 'sighting-2',
        latitude: 52.23,
        longitude: 21.01,
        kind: 'monitor',
        label: 'Unnamed bird, Monitor',
      },
    ]);
  });

  it('marks a removed sighting as a removed marker with the removed label', async () => {
    const removed: Sighting = { ...named, removedAt: '2026-10-12T08:00:00Z' };

    await render({ status: 'ok', ...warsaw }, of({ items: [removed, unnamed] }));

    expect(map().markers()).toEqual([
      {
        id: 'sighting-1',
        latitude: 52.23,
        longitude: 21.01,
        kind: 'urgent',
        removed: true,
        label: 'Limpy, Urgent, removed',
      },
      {
        id: 'sighting-2',
        latitude: 52.23,
        longitude: 21.01,
        kind: 'monitor',
        label: 'Unnamed bird, Monitor',
      },
    ]);
  });

  it('shows the Removed badge on the card of a selected removed sighting only', async () => {
    const removed: Sighting = { ...named, removedAt: '2026-10-12T08:00:00Z' };

    await render({ status: 'ok', ...warsaw }, of({ items: [removed, unnamed] }));
    map().markerSelect.emit('sighting-1');
    await settle();

    expect(text('mat-card app-removed-badge')).toBe('Removed');

    map().markerSelect.emit('sighting-2');
    await settle();

    expect(root().querySelector('mat-card app-removed-badge')).toBeNull();
  });

  it('marks a sighting hidden by a ban of its reporter as a muted marker with the hidden label', async () => {
    const hidden: Sighting = { ...named, isReporterBanned: true };

    await render({ status: 'ok', ...warsaw }, of({ items: [hidden, unnamed] }));

    expect(map().markers()[0]).toEqual({
      id: 'sighting-1',
      latitude: 52.23,
      longitude: 21.01,
      kind: 'urgent',
      removed: true,
      label: 'Limpy, Urgent, hidden',
    });
    expect(map().markers()[1].removed).toBeUndefined();
  });

  it('keeps the removed label when the reporter of a removed sighting is also banned', async () => {
    const both: Sighting = { ...named, removedAt: '2026-10-12T08:00:00Z', isReporterBanned: true };

    await render({ status: 'ok', ...warsaw }, of({ items: [both] }));

    expect(map().markers()[0].label).toBe('Limpy, Urgent, removed');
  });

  it('shows the Hidden badge on the card of a selected sighting hidden by a ban', async () => {
    const hidden: Sighting = { ...named, isReporterBanned: true };

    await render({ status: 'ok', ...warsaw }, of({ items: [hidden, unnamed] }));
    map().markerSelect.emit('sighting-1');
    await settle();

    expect(text('mat-card app-removed-badge')).toBe('Hidden');
  });

  it('passes the selected sighting to the map and clears it on Close', async () => {
    await render({ status: 'ok', ...warsaw });

    expect(map().selectedId()).toBeNull();

    map().markerSelect.emit('sighting-2');
    await settle();

    expect(map().selectedId()).toBe('sighting-2');

    button('Close').click();
    await settle();

    expect(map().selectedId()).toBeNull();
  });

  it('heads the page with the user position and says it is locating while it waits', async () => {
    await render(NEVER);

    expect(heading()).toBe('Sightings near you');
    expect(status()).toBe('Finding your location…');
    expect(findButton('Locate me')).toBeUndefined();
  });

  it('keeps the user-position heading once the position is known', async () => {
    await render({ status: 'ok', ...warsaw });

    expect(heading()).toBe('Sightings near you');
  });

  it.each(['denied', 'unavailable', 'timeout', 'unsupported'] as const)(
    'opens the neutral view with no query and asks to zoom in when the position is %s',
    async (outcome) => {
      await render({ status: outcome });

      expect(nearby).not.toHaveBeenCalled();
      expect(map().center()).toEqual(neutralMapView.centre);
      expect(map().zoom()).toBe(neutralMapView.zoom);
      expect(heading()).toBe('Sightings in this area');
      expect(status()).toBe('Zoom in to search an area');

      await zoomTo(10);

      expect(status()).toBe(hint);
    },
  );

  it('keeps the status element from the first render and changes only its text', async () => {
    const pending = new Subject<GeolocationOutcome>();
    await render(pending);
    const element = statusElement();

    expect(element.textContent?.trim()).toBe('Finding your location…');

    pending.next({ status: 'ok', ...warsaw });
    pending.complete();
    await settle();

    expect(statusElement()).toBe(element);
    expect(element.textContent?.trim()).toBe('2 open sightings within 10 km');
    expect(root().querySelectorAll('[role="status"]')).toHaveLength(1);
  });

  it('disables "Search this area" below zoom 10 and explains why in the status', async () => {
    await render({ status: 'denied' });
    map().centerChange.emit(krakow);
    await zoomTo(9);

    const search = button('Search this area');

    expect(search.getAttribute('aria-disabled')).toBe('true');
    expect(search.disabled).toBe(false);
    expect(search.getAttribute('aria-describedby')).toBe(statusElement().id);
    expect(status()).toBe('Zoom in to search an area');

    search.click();
    await settle();

    expect(nearby).not.toHaveBeenCalled();

    await zoomTo(10);

    expect(search.getAttribute('aria-disabled')).toBeNull();
    expect(search.hasAttribute('aria-describedby')).toBe(false);

    search.click();
    await settle();

    expect(nearby).toHaveBeenCalledExactlyOnceWith(krakow, noFilters);
  });

  it('disables "Search this area" while "Locate me" is pending', async () => {
    await render({ status: 'denied' });
    map().centerChange.emit(krakow);
    await zoomTo(10);
    const pending = new Subject<GeolocationOutcome>();
    currentPosition.mockReturnValue(pending);

    button('Locate me').click();
    await settle();

    const search = button('Search this area');

    expect(search.getAttribute('aria-disabled')).toBe('true');
    expect(search.getAttribute('aria-describedby')).toBe(statusElement().id);
    expect(status()).toBe('Finding your location…');

    search.click();
    await settle();

    expect(nearby).not.toHaveBeenCalled();

    pending.next({ status: 'timeout' });
    pending.complete();
    await settle();

    expect(search.getAttribute('aria-disabled')).toBeNull();

    search.click();
    await settle();

    expect(nearby).toHaveBeenCalledExactlyOnceWith(krakow, noFilters);
  });

  it('queries the current map centre when "Search this area" is pressed', async () => {
    await render({ status: 'denied' });
    map().centerChange.emit(krakow);
    await zoomTo(10);

    expect(nearby).not.toHaveBeenCalled();

    button('Search this area').click();
    await settle();

    expect(nearby).toHaveBeenCalledExactlyOnceWith(krakow, noFilters);
    expect(map().markers().length).toBe(2);
  });

  it('re-queries the moved centre after a position-based query', async () => {
    await render({ status: 'ok', ...warsaw });
    map().centerChange.emit(krakow);
    await settle();

    button('Search this area').click();
    await settle();

    expect(nearby).toHaveBeenNthCalledWith(1, warsaw, noFilters);
    expect(nearby).toHaveBeenNthCalledWith(2, krakow, noFilters);
  });

  it('shows an inline loading status while the query is in flight', async () => {
    const pending = new Subject<SightingList>();
    await render({ status: 'ok', ...warsaw }, pending);

    expect(statusElement().querySelector('app-loading-indicator')).not.toBeNull();
    expect(statusElement().querySelector('app-loading-indicator')?.hasAttribute('role')).toBe(
      false,
    );
    expect(status()).toBe('Loading…');
    expect(button('Search this area').getAttribute('aria-disabled')).toBe('true');

    pending.next({ items: [] });
    pending.complete();
    await settle();

    expect(root().querySelector('mat-progress-spinner')).toBeNull();
    expect(button('Search this area').getAttribute('aria-disabled')).toBeNull();
  });

  it('keeps the previous markers while a new search loads and clears the selection', async () => {
    await render({ status: 'ok', ...warsaw });
    map().markerSelect.emit('sighting-1');
    await settle();

    const pending = new Subject<SightingList>();
    nearby.mockReturnValue(pending);
    button('Search this area').click();
    await settle();

    expect(status()).toBe('Loading…');
    expect(
      map()
        .markers()
        .map((marker) => marker.id),
    ).toEqual(['sighting-1', 'sighting-2']);
    expect(map().selectedId()).toBeNull();
    expect(root().querySelector('mat-card')).toBeNull();

    pending.next({ items: [unnamed] });
    pending.complete();
    await settle();

    expect(
      map()
        .markers()
        .map((marker) => marker.id),
    ).toEqual(['sighting-2']);
    expect(status()).toBe('1 open sightings within 10 km');
  });

  it('reports the number of results in the status', async () => {
    await render({ status: 'ok', ...warsaw });

    expect(status()).toBe('2 open sightings within 10 km');
  });

  it('shows the empty state with the radius when the area has no sightings', async () => {
    await render({ status: 'ok', ...warsaw }, of({ items: [] }));

    expect(status()).toBe('No open sightings within 10 km of this area.');
    expect(map().markers()).toEqual([]);
  });

  it('shows the error in the toolbar status slot and a retry beside Search that repeats the last query', async () => {
    await render(
      { status: 'ok', ...warsaw },
      throwError(() => new HttpErrorResponse({ status: 500 })),
    );

    const toolbar = root().querySelector('.nearby-toolbar')!;
    const slot = toolbar.querySelector('.nearby-toolbar__slot')!;
    const alert = root().querySelector('app-alert[role="alert"]');

    expect(alert?.textContent?.trim()).toBe("We couldn't load sightings for this area.");
    expect(slot.contains(alert)).toBe(true);
    expect(alert?.parentElement).toBe(slot);
    expect(statusElement().contains(alert)).toBe(false);
    expect(toolbar.nextElementSibling).not.toBe(alert);
    expect(toolbar.querySelector('.nearby-toolbar__actions')?.contains(button('Try again'))).toBe(
      true,
    );
    expect(root().querySelectorAll('[role="status"]')).toHaveLength(1);
    expect(status()).toBe('');
    expect(statusElement().classList).toContain('pw-visually-hidden');

    nearby.mockReturnValue(of({ items: [named] }));
    button('Try again').click();
    await settle();

    expect(nearby).toHaveBeenCalledTimes(2);
    expect(nearby).toHaveBeenLastCalledWith(warsaw, noFilters);
    expect(root().querySelector('app-alert[role="alert"]')).toBeNull();
    expect(findButton('Try again')).toBeUndefined();
    expect(statusElement().classList).not.toContain('pw-visually-hidden');
    expect(map().markers().length).toBe(1);
    expect(document.activeElement).toBe(button('Search this area'));
  });

  it('shows the legend and a prompt in the aside when nothing is selected', async () => {
    await render({ status: 'ok', ...warsaw });

    const aside = root().querySelector('aside')!;

    expect(aside.querySelector('h2')?.textContent?.trim()).toBe('Criticality');
    expect(
      [...aside.querySelectorAll('ul > li > app-criticality-badge')].map((badge) =>
        badge.textContent?.trim(),
      ),
    ).toEqual(['Monitor', 'Needs help soon', 'Urgent']);
    expect(aside.textContent).toContain('Select a marker to see details');
    expect(aside.querySelector('mat-card')).toBeNull();
  });

  it('shows a card in the aside for the selected marker with a link to its details', async () => {
    await render({ status: 'ok', ...warsaw });
    map().markerSelect.emit('sighting-1');
    await settle();

    const card = root().querySelector<HTMLElement>('aside mat-card');
    const mapElement = root().querySelector('app-map-view');

    expect(card).not.toBeNull();
    expect(
      mapElement!.compareDocumentPosition(card!) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(card!.hasAttribute('aria-live')).toBe(false);
    expect(card!.querySelector('h2')?.textContent?.trim()).toBe('Limpy');
    expect(card!.textContent).toContain('Caught');
    expect(card!.textContent).toContain('Urgent');
    expect(card!.querySelector('a')?.getAttribute('href')).toBe('/sightings/sighting-1');
    expect(root().querySelector('aside')?.textContent).not.toContain(
      'Select a marker to see details',
    );
  });

  it('moves focus to the card heading after a marker is selected', async () => {
    await render({ status: 'ok', ...warsaw });
    map().markerSelect.emit('sighting-1');
    await settle();

    const cardHeading = root().querySelector<HTMLElement>('mat-card h2');

    expect(cardHeading?.getAttribute('tabindex')).toBe('-1');
    expect(document.activeElement).toBe(cardHeading);
  });

  it('returns focus to the marker of the closed card', async () => {
    await render({ status: 'ok', ...warsaw });
    map().markerSelect.emit('sighting-2');
    await settle();

    button('Close').click();
    await settle();

    expect(map().focusedMarkers).toEqual(['sighting-2']);
  });

  it('shows the unnamed label for a sighting without a name and closes the card', async () => {
    await render({ status: 'ok', ...warsaw });
    map().markerSelect.emit('sighting-2');
    await settle();

    expect(text('mat-card h2')).toBe('Unnamed bird');
    expect(text('mat-card')).toContain('Spotted');
    expect(text('mat-card')).toContain('Monitor');

    button('Close').click();
    await settle();

    expect(root().querySelector('mat-card')).toBeNull();
  });

  function listLink(): RouterLink {
    const link = fixture.debugElement
      .queryAll(By.directive(RouterLink))
      .find((candidate) => candidate.nativeElement.textContent?.trim() === 'List view');

    if (!link) throw new Error('No List view link');

    return link.injector.get(RouterLink);
  }

  it('links to the list view without a hand-over before any search has run', async () => {
    await render({ status: 'denied' });

    expect(listLink().href).toBe('/sightings/list');
    expect(listLink().state).toBeUndefined();
  });

  it('hands the last search centre and the filters to the list view after a search', async () => {
    await render({ status: 'ok', ...warsaw });

    expect(listLink().state).toEqual({ centre: warsaw, filters: noFilters });

    await applyFilters(urgentOnly);

    expect(listLink().state).toEqual({ centre: warsaw, filters: urgentOnly });
  });

  it('keeps the last search centre in the hand-over while the map moves without a search', async () => {
    await render({ status: 'ok', ...warsaw });
    map().centerChange.emit(krakow);
    await settle();

    expect(listLink().state).toEqual({ centre: warsaw, filters: noFilters });

    button('Search this area').click();
    await settle();

    expect(listLink().state).toEqual({ centre: krakow, filters: noFilters });
  });

  it('passes the current filters to the detail page through the selected card link', async () => {
    await render({ status: 'ok', ...warsaw });
    await applyFilters(urgentOnly);
    map().markerSelect.emit('sighting-1');
    await settle();

    const link = fixture.debugElement.query(By.css('aside mat-card a')).injector.get(RouterLink);

    expect(link.state).toEqual({ mapFilters: urgentOnly });
  });

  it('starts with the filters the list hands back and searches with them', async () => {
    await render({ status: 'ok', ...warsaw }, undefined, { mapFilters: urgentOnly });

    expect(nearby).toHaveBeenCalledWith(warsaw, urgentOnly);
    expect(filterRow().initial()).toEqual(urgentOnly);
    expect(listLink().state).toEqual({ centre: warsaw, filters: urgentOnly });
  });

  it('starts without filters when the navigation state holds no valid map filters', async () => {
    await render({ status: 'ok', ...warsaw }, undefined, { mapFilters: { statuses: 'all' } });

    expect(nearby).toHaveBeenCalledWith(warsaw, noFilters);
    expect(filterRow().initial()).toEqual(noFilters);
  });

  it('keeps the chosen filters in its history entry so Back restores them', async () => {
    await render({ status: 'ok', ...warsaw });
    await applyFilters(urgentOnly);

    expect(TestBed.inject(Location).getState()).toEqual(
      expect.objectContaining({ mapFilters: urgentOnly }),
    );
  });

  it('puts a prominent "Report sighting" link above the map', async () => {
    await render({ status: 'denied' });

    const link = [...root().querySelectorAll('a')].find(
      (anchor) => anchor.textContent?.trim() === 'Report sighting',
    );

    expect(link?.getAttribute('href')).toBe('/sightings/new');
    expect(
      link!.compareDocumentPosition(root().querySelector('app-map-view')!) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it.each(['denied', 'unavailable', 'timeout'] as const)(
    'offers "Locate me" after "Search this area" when the position is %s',
    async (outcome) => {
      await render({ status: outcome });

      const search = button('Search this area');
      const locate = button('Locate me');

      expect(findButton('Use my location')).toBeUndefined();
      expect(
        search.compareDocumentPosition(locate) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
      expect(locate.disabled).toBe(false);
    },
  );

  it.each([{ status: 'ok', ...warsaw }, { status: 'unsupported' }] as const)(
    'does not offer "Locate me" when the position is $status',
    async (outcome) => {
      await render(outcome);

      expect(findButton('Locate me')).toBeUndefined();
      expect(findButton('Use my location')).toBeUndefined();
    },
  );

  it('recentres, switches the heading and searches when "Locate me" succeeds', async () => {
    await render({ status: 'timeout' });
    const pending = new Subject<GeolocationOutcome>();
    currentPosition.mockReturnValue(pending);

    const locate = button('Locate me');

    locate.focus();
    locate.click();
    await settle();

    expect(currentPosition).toHaveBeenLastCalledWith(false);
    expect(status()).toBe('Finding your location…');
    expect(locate.getAttribute('aria-disabled')).toBe('true');
    expect(locate.disabled).toBe(false);
    expect(document.activeElement).toBe(locate);

    pending.next({ status: 'ok', ...krakow });
    pending.complete();
    await settle();

    expect(map().center()).toEqual(krakow);
    expect(map().zoom()).toBe(nearbyMapZoom);
    expect(heading()).toBe('Sightings near you');
    expect(findButton('Locate me')).toBeUndefined();
    expect(nearby).toHaveBeenCalledExactlyOnceWith(krakow, noFilters);
    expect(status()).toBe('2 open sightings within 10 km');
    expect(document.activeElement).toBe(button('Search this area'));
  });

  it('keeps the button and the hint when "Locate me" fails again', async () => {
    await render({ status: 'denied' });
    await zoomTo(10);
    currentPosition.mockReturnValue(of({ status: 'timeout' }));

    button('Locate me').click();
    await settle();

    expect(currentPosition).toHaveBeenCalledTimes(2);
    expect(button('Locate me').disabled).toBe(false);
    expect(status()).toBe(hint);
    expect(heading()).toBe('Sightings in this area');
    expect(map().center()).toEqual(neutralMapView.centre);
    expect(nearby).not.toHaveBeenCalled();
  });

  it('keeps the search result when "Locate me" fails after a search', async () => {
    await render({ status: 'denied' });
    map().centerChange.emit(krakow);
    await zoomTo(10);
    button('Search this area').click();
    await settle();
    currentPosition.mockReturnValue(of({ status: 'timeout' }));

    button('Locate me').click();
    await settle();

    expect(status()).toBe('2 open sightings within 10 km');
    expect(map().markers().length).toBe(2);
    expect(findButton('Locate me')).toBeDefined();
  });

  it('ignores a second "Locate me" press while the first request is pending', async () => {
    await render({ status: 'denied' });
    const pending = new Subject<GeolocationOutcome>();
    currentPosition.mockReturnValue(pending);

    buttonDebug('Locate me').triggerEventHandler('click');
    await settle();
    buttonDebug('Locate me').triggerEventHandler('click');
    await settle();

    expect(currentPosition).toHaveBeenCalledTimes(2);
    expect(status()).toBe('Finding your location…');

    pending.next({ status: 'ok', ...krakow });
    pending.complete();
    await settle();

    expect(map().center()).toEqual(krakow);
    expect(nearby).toHaveBeenCalledExactlyOnceWith(krakow, noFilters);
  });

  it('drops the result status and disables Search while the map failed, and restores them on recovery', async () => {
    await render({ status: 'ok', ...warsaw });

    expect(status()).toBe('2 open sightings within 10 km');

    await failMap(true);

    const search = button('Search this area');

    expect(status()).toBe('');
    expect(status()).not.toContain('2');
    expect(search.getAttribute('aria-disabled')).toBe('true');
    expect(search.hasAttribute('aria-describedby')).toBe(false);

    await failMap(false);

    expect(status()).toBe('2 open sightings within 10 km');
    expect(search.getAttribute('aria-disabled')).toBeNull();
    expect(map().markers().length).toBe(2);
  });

  it('drops the empty status while the map failed', async () => {
    await render({ status: 'ok', ...warsaw }, of({ items: [] }));

    await failMap(true);

    expect(status()).toBe('');

    await failMap(false);

    expect(status()).toBe('No open sightings within 10 km of this area.');
  });

  it('drops the zoom-in text while the map failed and an unknown position is zoomed out', async () => {
    await render({ status: 'denied' });

    expect(status()).toBe('Zoom in to search an area');

    await failMap(true);

    expect(status()).toBe('');
    expect(button('Search this area').getAttribute('aria-disabled')).toBe('true');
    expect(button('Search this area').hasAttribute('aria-describedby')).toBe(false);

    await failMap(false);

    expect(status()).toBe('Zoom in to search an area');
    expect(button('Search this area').getAttribute('aria-describedby')).toBe(statusElement().id);
  });

  it('drops the hint at zoom 10 while the map failed', async () => {
    await render({ status: 'denied' });
    await zoomTo(10);

    expect(status()).toBe(hint);

    await failMap(true);

    expect(status()).toBe('');
    expect(button('Search this area').getAttribute('aria-disabled')).toBe('true');

    await failMap(false);

    expect(status()).toBe(hint);
    expect(button('Search this area').getAttribute('aria-disabled')).toBeNull();
  });

  it('keeps the loading indicator while the map failed', async () => {
    const pending = new Subject<SightingList>();
    await render({ status: 'ok', ...warsaw }, pending);

    await failMap(true);

    expect(statusElement().querySelector('app-loading-indicator')).not.toBeNull();
    expect(status()).toBe('Loading…');
    expect(button('Search this area').getAttribute('aria-describedby')).toBe(statusElement().id);
  });

  it('keeps the nearby error alert and its retry while the map failed', async () => {
    await render(
      { status: 'ok', ...warsaw },
      throwError(() => new HttpErrorResponse({ status: 500 })),
    );

    await failMap(true);

    expect(root().querySelector('app-alert[role="alert"]')?.textContent?.trim()).toBe(
      "We couldn't load sightings for this area.",
    );
    expect(findButton('Try again')).toBeDefined();
    expect(status()).toBe('');
    expect(button('Search this area').hasAttribute('aria-describedby')).toBe(false);
  });

  it('keeps the filter row collapsed below the toolbar until Show filters opens it', async () => {
    await render({ status: 'ok', ...warsaw });

    const toolbar = root().querySelector('.nearby-toolbar')!;
    const filters = root().querySelector<HTMLElement>('app-sighting-filters')!;
    const toggle = button('Show filters');

    expect(filters.previousElementSibling).toBe(toolbar);
    expect(filters.hidden).toBe(true);
    expect(toggle.getAttribute('aria-controls')).toBe(filters.id);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');

    toggle.click();
    await settle();

    expect(filters.hidden).toBe(false);
    expect(toggle.textContent?.trim()).toBe('Hide filters');
    expect(toggle.getAttribute('aria-expanded')).toBe('true');

    toggle.click();
    await settle();

    expect(filters.hidden).toBe(true);
    expect(toggle.textContent?.trim()).toBe('Show filters');
  });

  it('shows how many filter values are chosen on Show filters while the row is collapsed', async () => {
    await render({ status: 'ok', ...warsaw });
    await applyFilters({
      statuses: [SightingStatus.caught],
      criticalities: [SightingCriticality.monitor, SightingCriticality.urgent],
    });

    const toggle = button('Show filters (3)');

    expect(toggle.getAttribute('aria-expanded')).toBe('false');

    toggle.click();
    await settle();

    expect(toggle.textContent?.trim()).toBe('Hide filters');

    toggle.click();
    await applyFilters(noFilters);

    expect(toggle.textContent?.trim()).toBe('Show filters');
  });

  it('disables the filters while the position is being located', async () => {
    const pending = new Subject<GeolocationOutcome>();
    await render(pending);

    const selects = () => [...root().querySelectorAll('app-sighting-filters mat-select')];

    expect(selects().map((select) => select.getAttribute('aria-disabled'))).toEqual([
      'true',
      'true',
    ]);

    pending.next({ status: 'ok', ...warsaw });
    pending.complete();
    await settle();

    expect(selects().map((select) => select.getAttribute('aria-disabled'))).toEqual([
      'false',
      'false',
    ]);
  });

  it('re-runs the last search centre with the chosen filters and clears the selection', async () => {
    await render({ status: 'ok', ...warsaw });
    map().centerChange.emit(krakow);
    map().markerSelect.emit('sighting-1');
    await settle();

    const pending = new Subject<SightingList>();
    nearby.mockReturnValue(pending);
    await applyFilters(urgentOnly);

    expect(nearby).toHaveBeenCalledTimes(2);
    expect(nearby).toHaveBeenLastCalledWith(warsaw, urgentOnly);
    expect(map().selectedId()).toBeNull();
    expect(root().querySelector('mat-card')).toBeNull();
    expect(status()).toBe('Loading…');
    expect(
      map()
        .markers()
        .map((marker) => marker.id),
    ).toEqual(['sighting-1', 'sighting-2']);

    pending.next({ items: [named] });
    pending.complete();
    await settle();

    expect(
      map()
        .markers()
        .map((marker) => marker.id),
    ).toEqual(['sighting-1']);
    expect(status()).toBe('1 open sightings within 10 km');
  });

  it('keeps the filters for the next search area', async () => {
    await render({ status: 'ok', ...warsaw });
    await applyFilters(urgentOnly);
    map().centerChange.emit(krakow);
    await settle();

    button('Search this area').click();
    await settle();

    expect(nearby).toHaveBeenLastCalledWith(krakow, urgentOnly);
  });

  it('only stores the filters while there is no search centre yet', async () => {
    await render({ status: 'denied' });
    await applyFilters(urgentOnly);

    expect(nearby).not.toHaveBeenCalled();
    expect(status()).toBe('Zoom in to search an area');

    map().centerChange.emit(krakow);
    await zoomTo(10);
    button('Search this area').click();
    await settle();

    expect(nearby).toHaveBeenCalledExactlyOnceWith(krakow, urgentOnly);
  });

  it('only stores the filters while the map is zoomed out', async () => {
    await render({ status: 'ok', ...warsaw });
    map().centerChange.emit(krakow);
    await zoomTo(9);
    await applyFilters(urgentOnly);

    expect(nearby).toHaveBeenCalledTimes(1);
    expect(status()).toBe('Zoom in to search an area');

    await zoomTo(10);
    button('Search this area').click();
    await settle();

    expect(nearby).toHaveBeenLastCalledWith(krakow, urgentOnly);
  });

  it('only stores the filters while the map failed to load', async () => {
    await render({ status: 'ok', ...warsaw });
    map().loadFailed.emit(true);
    await settle();
    await applyFilters(urgentOnly);

    expect(nearby).toHaveBeenCalledTimes(1);
  });

  it('shows the no-match text when a filtered search finds nothing', async () => {
    await render({ status: 'ok', ...warsaw });
    nearby.mockReturnValue(of({ items: [] }));

    await applyFilters(urgentOnly);

    expect(status()).toBe('No open sightings within 10 km match the selected filters.');
    expect(map().markers()).toEqual([]);
  });

  it('shows the radius-only empty text again once the filters are cleared', async () => {
    await render({ status: 'ok', ...warsaw }, of({ items: [] }));
    await applyFilters(urgentOnly);

    expect(status()).toBe('No open sightings within 10 km match the selected filters.');

    await applyFilters(noFilters);

    expect(nearby).toHaveBeenLastCalledWith(warsaw, noFilters);
    expect(status()).toBe('No open sightings within 10 km of this area.');
  });
});
