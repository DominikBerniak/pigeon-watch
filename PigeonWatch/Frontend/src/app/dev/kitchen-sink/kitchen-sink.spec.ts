import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ApplicationRef, DebugElement, EnvironmentInjector, createComponent } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { ResourceService } from '../../core/resources/resource.service';
import { NearbyMapPage } from '../../features/sightings/nearby-map-page/nearby-map-page';
import { PhotoEncoder } from '../../features/sightings/shared/photo-encoder';
import { SightingDetailPage } from '../../features/sightings/sighting-detail-page/sighting-detail-page';
import { LEAFLET_LOADER, MapView } from '../../shared/map/map-view/map-view';
import { MapViewStub } from '../../shared/map/testing/map-view-stub';
import { CellDefinition, cellGroups } from './cell-definitions';
import {
  sinkCommentCooldownSeconds,
  sinkCommentPageSize,
  sinkComments,
  sinkCommentTotal,
  sinkContactThread,
  sinkEditableSighting,
  sinkAdminMessages,
  sinkAdminWarningMessages,
  sinkInboxPageSize,
  sinkPendingWarning,
  sinkListSightings,
  sinkLockedSighting,
  sinkLongNameSighting,
  sinkOwnSighting,
  sinkOwnRemovedSighting,
  sinkMessagePageSize,
  sinkPhotoSighting,
  sinkPosition,
  sinkRemovedListSighting,
  sinkSightings,
  sinkStartThreadTraceId,
  sinkThreads,
  sinkAdminThreadItems,
  sinkAdminUserItems,
  sinkBanReason,
  sinkModeratedUserId,
  sinkModerationThreadTotal,
} from './cell-stubs';
import { KitchenSink } from './kitchen-sink';

const patience = { timeout: 2000, interval: 25 };
const manualRunPatience = { timeout: 10_000, interval: 25 };
const sinkTestTimeout = 30_000;
const sinkRenderTimeout = 30_000;
const sinkPhotoUrl = 'blob:sink-photo';

describe('KitchenSink', { timeout: sinkTestTimeout }, () => {
  let fixture: ComponentFixture<KitchenSink>;
  let root: HTMLElement;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        {
          provide: PhotoEncoder,
          useValue: { createPreviewUrl: () => sinkPhotoUrl, revokePreviewUrl: () => undefined },
        },
      ],
    });
    TestBed.overrideComponent(NearbyMapPage, {
      remove: { imports: [MapView] },
      add: { imports: [MapViewStub] },
    });
    TestBed.overrideComponent(SightingDetailPage, {
      remove: { imports: [MapView] },
      add: { imports: [MapViewStub] },
    });
    fixture = TestBed.createComponent(KitchenSink);
    root = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();
  }, sinkRenderTimeout);

  function cell(id: string): HTMLElement {
    const element = root.querySelector<HTMLElement>(`[data-cell="${id}"]`);

    if (!element) throw new Error(`No cell ${id}`);

    return element;
  }

  function cellDebug(id: string): DebugElement {
    return fixture.debugElement.query(By.css(`[data-cell="${id}"]`));
  }

  function mapOf(id: string): MapViewStub {
    return cellDebug(id).query(By.directive(MapViewStub)).componentInstance as MapViewStub;
  }

  function label(key: string, ...args: unknown[]): string {
    return TestBed.inject(ResourceService).translate(key, ...args);
  }

  function dialog(): HTMLElement | null {
    return document.querySelector<HTMLElement>('app-password-dialog');
  }

  async function eventually(check: () => void): Promise<void> {
    await vi.waitFor(() => {
      fixture.detectChanges();
      check();
    }, patience);
  }

  async function runManualOf(id: string): Promise<void> {
    const button = cell(id).querySelector<HTMLButtonElement>('header button')!;

    button.click();
    fixture.detectChanges();
    expect(button.disabled).toBe(true);
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(button.disabled).toBe(false);
    }, manualRunPatience);
  }

  async function openDialogOf(id: string): Promise<void> {
    cell(id).querySelector<HTMLButtonElement>('header button')?.click();
    await eventually(() => expect(dialog()).not.toBeNull());
  }

  function textOf(element: Element | null | undefined): string {
    return element?.textContent?.trim() ?? '';
  }

  function buttonOf(id: string, key: string): HTMLButtonElement | null {
    return (
      [...cell(id).querySelectorAll<HTMLButtonElement>('button')].find(
        (button) => textOf(button) === label(key),
      ) ?? null
    );
  }

  function statusOf(id: string): string {
    return textOf(cell(id).querySelector('[role="status"]'));
  }

  function chooseNextLocation(id: string, mode: string): void {
    const select = cell(id).querySelector<HTMLSelectElement>('header select');

    if (!select) throw new Error(`No next-location control in ${id}`);

    select.value = mode;
    select.dispatchEvent(new Event('change'));
  }

  it('hides the global warm-up panel while it is shown and restores it on destroy', () => {
    const panel = document.createElement('app-warmup-panel');
    document.body.appendChild(panel);

    const sink = TestBed.createComponent(KitchenSink);

    expect(panel.hidden).toBe(true);

    sink.destroy();

    expect(panel.hidden).toBe(false);
    panel.remove();
  });

  it('renders every cell once with its label and the page of its group', () => {
    const definitions = cellGroups.flatMap((group) => group.cells);
    const pageOf: Record<CellDefinition['group'], string> = {
      profile: 'app-profile-page',
      nearbyMap: 'app-nearby-map-page',
      sightingDetail: 'app-sighting-detail-page',
      sightingEdit: 'app-edit-sighting-page',
      sightingList: 'app-sighting-list-page',
      messages: 'app-messages-page',
      header: 'app-messages-link',
      warningBanner: 'app-warning-banner',
      adminUsers: 'app-admin-users-page',
      adminUser: 'app-admin-user-page',
    };

    expect(root.querySelectorAll('app-state-cell').length).toBe(definitions.length);
    expect(new Set(definitions.map((definition) => definition.id)).size).toBe(definitions.length);

    for (const definition of definitions) {
      const element = cell(definition.id);

      expect(textOf(element.querySelector('h3'))).toBe(definition.label);
      expect(
        element.querySelectorAll(
          'app-profile-page, app-nearby-map-page, app-sighting-detail-page, app-edit-sighting-page, app-sighting-list-page, app-messages-page, app-messages-link, app-warning-banner, app-admin-users-page, app-admin-user-page',
        ),
      ).toHaveLength(1);
      expect(element.querySelector(pageOf[definition.group])).not.toBeNull();
    }
  });

  it('heads the page and each view group', () => {
    expect(textOf(root.querySelector('h1'))).toBe('Kitchen sink');
    expect([...root.querySelectorAll('.sink__group > h2')].map(textOf)).toEqual(
      cellGroups.map((group) => group.title),
    );
  });

  it('shows the locating map state', async () => {
    await eventually(() => {
      expect(textOf(cell('map-locating').querySelector('[role="status"]'))).toBe(
        label('map.locating'),
      );
      expect(cell('map-locating').querySelector('app-alert')).toBeNull();
    });
  });

  it('asks to zoom in and disables Search when the position is unknown at the country view', async () => {
    await eventually(() => {
      expect(statusOf('map-zoomed-out')).toBe(label('map.zoomToSearch'));
      expect(textOf(cell('map-zoomed-out').querySelector('h1'))).toBe(label('map.titleArea'));
      expect(mapOf('map-zoomed-out').markers()).toEqual([]);
      expect(buttonOf('map-zoomed-out', 'map.searchArea')?.getAttribute('aria-disabled')).toBe(
        'true',
      );
      expect(buttonOf('map-zoomed-out', 'map.locateMe')).not.toBeNull();
    });
  });

  it('shows the hint and enables Search once an unknown position is zoomed to level 10', async () => {
    mapOf('map-hint').zoomChange.emit(10);

    await eventually(() => {
      expect(statusOf('map-hint')).toBe(label('map.hint'));
      expect(buttonOf('map-hint', 'map.searchArea')?.hasAttribute('aria-disabled')).toBe(false);
    });
  });

  it('keeps "Locate me" and the zoom reason when the next answer times out again', async () => {
    await eventually(() => expect(buttonOf('map-use-my-location', 'map.locateMe')).not.toBeNull());

    chooseNextLocation('map-use-my-location', 'timeout');
    buttonOf('map-use-my-location', 'map.locateMe')?.click();

    await eventually(() => {
      expect(statusOf('map-use-my-location')).toBe(label('map.zoomToSearch'));
      expect(buttonOf('map-use-my-location', 'map.locateMe')?.disabled).toBe(false);
      expect(textOf(cell('map-use-my-location').querySelector('h1'))).toBe(label('map.titleArea'));
    });
  });

  it('recentres and searches when the next "Locate me" answer finds the position', async () => {
    await eventually(() => expect(buttonOf('map-use-my-location', 'map.locateMe')).not.toBeNull());

    chooseNextLocation('map-use-my-location', 'ok');
    buttonOf('map-use-my-location', 'map.locateMe')?.click();

    await eventually(() => {
      expect(textOf(cell('map-use-my-location').querySelector('h1'))).toBe(label('map.title'));
      expect(mapOf('map-use-my-location').center()).toEqual(sinkPosition);
      expect(mapOf('map-use-my-location').markers()).toHaveLength(sinkSightings.length);
      expect(buttonOf('map-use-my-location', 'map.locateMe')).toBeNull();
    });
  });

  it('disables "Locate me" while a repeated location request is pending', async () => {
    await eventually(() => {
      expect(statusOf('map-retry-locating')).toBe(label('map.locating'));
      expect(buttonOf('map-retry-locating', 'map.locateMe')?.getAttribute('aria-disabled')).toBe(
        'true',
      );
      expect(buttonOf('map-retry-locating', 'map.searchArea')?.getAttribute('aria-disabled')).toBe(
        'true',
      );
    });
  });

  it('shows the spinner while the nearby query is pending', async () => {
    await eventually(() => {
      expect(
        cell('map-loading').querySelector('[role="status"] mat-progress-spinner'),
      ).not.toBeNull();
      expect(mapOf('map-loading').center()).toEqual(sinkPosition);
    });
  });

  it('keeps the previous markers and disables Search while a repeated search loads', async () => {
    await eventually(() => {
      expect(
        cell('map-loading-kept').querySelector('[role="status"] app-loading-indicator'),
      ).not.toBeNull();
      expect(mapOf('map-loading-kept').markers()).toHaveLength(sinkSightings.length);
      expect(buttonOf('map-loading-kept', 'map.searchArea')?.getAttribute('aria-disabled')).toBe(
        'true',
      );
    });
  });

  it('shows a marker for every fixture sighting', async () => {
    await eventually(() => {
      const markers = mapOf('map-loaded').markers();

      expect(markers.map((marker) => marker.id)).toEqual(
        sinkSightings.map((sighting) => sighting.id),
      );
      expect(new Set(markers.map((marker) => marker.kind))).toEqual(
        new Set(['monitor', 'needsHelpSoon', 'urgent']),
      );
      expect(markers.map((marker) => marker.label)).toContain(
        label('map.markerLabel', label('sighting.unnamed'), label('sighting.criticality.monitor')),
      );
    });
  });

  it('shows the card of the selected marker', async () => {
    await eventually(() => expect(mapOf('map-selected').markers()).toHaveLength(4));

    mapOf('map-selected').markerSelect.emit('sink-urgent');

    await eventually(() => {
      expect(textOf(cell('map-selected').querySelector('mat-card h2'))).toBe('Limpy');
      expect(mapOf('map-selected').selectedId()).toBe('sink-urgent');
    });
  });

  it('offers the selection as a header action so no cell takes focus on load', () => {
    for (const id of ['map-selected', 'map-selected-keyboard']) {
      const action = cell(id).querySelector('header button');

      expect(textOf(action)).not.toBe('');
      expect(cell(id).querySelector('mat-card')).toBeNull();
    }
  });

  it('shows the card of the marker selected with the keyboard', async () => {
    await eventually(() => expect(mapOf('map-selected-keyboard').markers()).toHaveLength(4));

    mapOf('map-selected-keyboard').markerSelect.emit('sink-needs-help-soon');

    await eventually(() => {
      expect(textOf(cell('map-selected-keyboard').querySelector('mat-card h2'))).toBe('Limpy');
      expect(mapOf('map-selected-keyboard').selectedId()).toBe('sink-needs-help-soon');
    });
  });

  it('narrows the markers to Urgent when the filter is chosen from the cell header', async () => {
    const id = 'map-filtered';

    await eventually(() => expect(mapOf(id).markers()).toHaveLength(sinkSightings.length));

    expect(cell(id).querySelector('app-sighting-filters')).not.toBeNull();

    await runManualOf(id);

    await eventually(() => {
      expect(
        mapOf(id)
          .markers()
          .map((marker) => marker.id),
      ).toEqual(['sink-urgent']);
      expect(statusOf(id)).toBe(label('map.found', 1, 10));
      expect(cell(id).querySelector<HTMLElement>('app-sighting-filters')?.hidden).toBe(false);
      expect(
        [...cell(id).querySelectorAll('button')].some(
          (button) => button.textContent?.trim() === label('map.filters.hide'),
        ),
      ).toBe(true);
      expect(
        [...cell(id).querySelectorAll('app-sighting-filters mat-select')].map((select) =>
          select.getAttribute('aria-expanded'),
        ),
      ).toEqual(['false', 'false']);
    });
  });

  it('shows the no-match text when the chosen filter matches nothing', async () => {
    const id = 'map-filtered-no-match';

    await eventually(() => expect(mapOf(id).markers()).toHaveLength(sinkSightings.length));

    await runManualOf(id);

    await eventually(() => {
      expect(statusOf(id)).toBe(label('map.filters.noMatch', 10));
      expect(statusOf(id)).not.toBe(label('map.empty', 10));
      expect(mapOf(id).markers()).toEqual([]);
    });
  });

  it('shows the empty text when nothing is nearby', async () => {
    await eventually(() => {
      expect(textOf(cell('map-empty').querySelector('[role="status"]'))).toBe(
        label('map.empty', 10),
      );
    });
  });

  it('shows the nearby error as an alert', async () => {
    await eventually(() => {
      expect(textOf(cell('map-nearby-error').querySelector('app-alert[role="alert"]'))).toBe(
        label('map.error'),
      );
    });
  });

  it('shows Search, Try again and Locate me together with the alert in the slot after a denied location', async () => {
    const id = 'map-nearby-error-after-denied';

    mapOf(id).zoomChange.emit(10);
    await eventually(() => expect(statusOf(id)).toBe(label('map.hint')));

    buttonOf(id, 'map.searchArea')?.click();

    await eventually(() => {
      expect(textOf(cell(id).querySelector('app-alert[role="alert"]'))).toBe(label('map.error'));
    });

    const slot = cell(id).querySelector('.nearby-toolbar__slot');

    expect(buttonOf(id, 'map.searchArea')).not.toBeNull();
    expect(buttonOf(id, 'map.retry')).not.toBeNull();
    expect(buttonOf(id, 'map.locateMe')).not.toBeNull();
    expect(slot?.contains(cell(id).querySelector('app-alert[role="alert"]'))).toBe(true);
    expect(cell(id).querySelectorAll('[role="status"]')).toHaveLength(1);
  });

  it('gives the map-library cell a loader that fails', async () => {
    const loader = cellDebug('map-load-failed').injector.get(LEAFLET_LOADER);

    await expect(firstValueFrom(loader())).rejects.toThrow();
  });

  it('gives the failed-map cell with an unknown position a loader that fails', async () => {
    const loader = cellDebug('map-load-failed-unknown-position').injector.get(LEAFLET_LOADER);

    await expect(firstValueFrom(loader())).rejects.toThrow();
  });

  it('drops the zoom status and keeps Search disabled when the map fails with an unknown position', async () => {
    const id = 'map-load-failed-unknown-position';

    await eventually(() => expect(statusOf(id)).toBe(label('map.zoomToSearch')));

    mapOf(id).loadFailed.emit(true);

    await eventually(() => {
      expect(statusOf(id)).toBe('');
      expect(buttonOf(id, 'map.searchArea')?.getAttribute('aria-disabled')).toBe('true');
      expect(buttonOf(id, 'map.searchArea')?.hasAttribute('aria-describedby')).toBe(false);
    });
  });

  it('draws focusable markers with no tile images through a map cell loader', async () => {
    const appRef = TestBed.inject(ApplicationRef);
    const host = document.createElement('div');
    document.body.appendChild(host);
    const map = createComponent(MapView, {
      environmentInjector: TestBed.inject(EnvironmentInjector),
      elementInjector: cellDebug('map-loaded').injector,
      hostElement: host,
    });
    appRef.attachView(map.hostView);
    map.setInput('label', 'Map');
    map.setInput('center', sinkPosition);
    map.setInput('zoom', 12);
    map.setInput('markers', [{ ...sinkPosition, id: 'marker', kind: 'urgent', label: 'Limpy' }]);

    try {
      await vi.waitFor(() => {
        appRef.tick();
        expect(host.querySelector('.pw-map-marker--urgent')?.getAttribute('tabindex')).toBe('0');
      }, patience);

      expect(host.querySelector('.leaflet-tile-pane')).not.toBeNull();
      expect(host.querySelector('img')).toBeNull();
    } finally {
      map.destroy();
      host.remove();
    }
  });

  function headingOf(id: string): string {
    return textOf(cell(id).querySelector('app-page-card h1'));
  }

  it('shows the loaded sighting with its heading and seven rows', async () => {
    await eventually(() => {
      expect(headingOf('detail-loaded')).toBe('Limpy');
      expect(factRowsOf('detail-loaded')).toHaveLength(7);
      expect(cell('detail-loaded').querySelector('app-criticality-badge')).not.toBeNull();
      expect(cell('detail-loaded').querySelector('app-map-view')).toBeNull();
      expect(buttonOf('detail-loaded', 'sighting.detail.showMap')).not.toBeNull();
    });
  });

  it('shows the unnamed label as the heading of an unnamed sighting', async () => {
    await eventually(() => expect(headingOf('detail-unnamed')).toBe(label('sighting.unnamed')));
  });

  it('shows a long sighting name in the heading', async () => {
    await eventually(() => {
      expect(headingOf('detail-long-name')).toBe(sinkLongNameSighting.name);
      expect(factRowsOf('detail-long-name')).toHaveLength(7);
    });
  });

  it('shows one display-only map with a single marker once "Show map" is pressed', async () => {
    await eventually(() => {
      expect(cell('detail-map-shown').querySelectorAll('app-map-view')).toHaveLength(1);
      expect(mapOf('detail-map-shown').interactiveMarkers()).toBe(false);
      expect(mapOf('detail-map-shown').markers()).toHaveLength(1);
      expect(buttonOf('detail-map-shown', 'sighting.detail.hideMap')).not.toBeNull();
    });
  });

  it('shows the not-found state as an info alert without Try again', async () => {
    await eventually(() => {
      const alert = cell('detail-not-found').querySelector('app-alert');

      expect(textOf(alert)).toBe(label('sighting.errors.notFound'));
      expect(alert?.getAttribute('kind')).toBe('info');
      expect(cell('detail-not-found').querySelector('app-alert[role="alert"]')).toBeNull();
      expect(buttonOf('detail-not-found', 'sighting.detail.retry')).toBeNull();
      expect(cell('detail-not-found').querySelector('dl')).toBeNull();
    });
  });

  it('shows the error state as an alert with Try again', async () => {
    await eventually(() => {
      expect(textOf(cell('detail-error').querySelector('app-alert[role="alert"]'))).toBe(
        label('sighting.errors.generic'),
      );
      expect(buttonOf('detail-error', 'sighting.detail.retry')).not.toBeNull();
      expect(cell('detail-error').querySelector('dl')).toBeNull();
    });
  });

  it('shows the loading indicator under the Sighting heading while the request is pending', async () => {
    await eventually(() => {
      expect(cell('detail-loading').querySelector('app-loading-indicator')).not.toBeNull();
      expect(headingOf('detail-loading')).toBe(label('sighting.detail.title'));
      expect(cell('detail-loading').querySelector('dl')).toBeNull();
    });
  });

  it('recovers after Try again is pressed from the cell header and moves focus to the heading', async () => {
    const id = 'detail-error-then-loaded';

    await eventually(() => expect(buttonOf(id, 'sighting.detail.retry')).not.toBeNull());

    expect(cell(id).querySelector('header button')).not.toBeNull();
    expect(cell(id).querySelector('dl')).toBeNull();

    for (const heading of root.querySelectorAll('[data-cell^="detail-"] app-page-card h1')) {
      expect(document.activeElement).not.toBe(heading);
    }

    cell(id).querySelector<HTMLButtonElement>('header button')?.click();

    await eventually(() => {
      expect(headingOf(id)).toBe('Limpy');
      expect(pageAlertOf(id)).toBeNull();
      expect(factRowsOf(id)).toHaveLength(7);
      expect(document.activeElement).toBe(cell(id).querySelector('app-page-card h1'));
    });
  });

  it('gives the map-library cell a loader that fails and renders the page with the toggle', async () => {
    const id = 'detail-map-load-failed';
    const loader = cellDebug(id).injector.get(LEAFLET_LOADER);

    await expect(firstValueFrom(loader())).rejects.toThrow();

    await eventually(() => {
      expect(headingOf(id)).toBe('Limpy');
      expect(buttonOf(id, 'sighting.detail.hideMap')).not.toBeNull();
      expect(cell(id).querySelectorAll('app-map-view')).toHaveLength(1);
    });
  });

  it('shows the generated photo as an open-photo button beside the key facts', async () => {
    const id = 'detail-photo-loaded';

    await eventually(() => {
      const trigger = cell(id).querySelector('button.sighting-detail__photo');
      const image = trigger?.querySelector('img');

      expect(headingOf(id)).toBe(sinkPhotoSighting.name);
      expect(trigger?.getAttribute('aria-label')).toBe(label('sighting.detail.photoOpen'));
      expect(image?.getAttribute('src')).toBe(sinkPhotoUrl);
      expect(image?.getAttribute('alt')).toBe(
        label('sighting.detail.photoAlt', sinkPhotoSighting.name),
      );
      expect(cell(id).querySelector('.sighting-detail__photo + dl.sighting-detail__facts')).not.toBeNull();
      expect(factRowsOf(id)).toHaveLength(7);
    });
  });

  it('shows the photo placeholder with its loading label while the details are already shown', async () => {
    const id = 'detail-photo-loading';

    await eventually(() => {
      const spinner = cell(id).querySelector(
        '.sighting-detail__photo-placeholder app-loading-indicator mat-progress-spinner',
      );

      expect(spinner?.getAttribute('aria-label')).toBe(label('sighting.detail.photoLoading'));
      expect(cell(id).querySelector('figure')).toBeNull();
      expect(factRowsOf(id)).toHaveLength(7);
    });
  });

  it('shows the inline photo message while the details stay visible', async () => {
    const id = 'detail-photo-error';

    await eventually(() => {
      expect(textOf(cell(id).querySelector('.sighting-detail__details > app-alert'))).toBe(
        label('sighting.detail.photoError'),
      );
      expect(cell(id).querySelector('figure')).toBeNull();
      expect(factRowsOf(id)).toHaveLength(7);
    });
  });

  function factRowsOf(id: string): NodeListOf<Element> {
    return cell(id).querySelectorAll(
      '.sighting-detail__summary > dl > div, .sighting-detail__details > dl > div',
    );
  }

  function pageAlertOf(id: string): Element | null {
    return (
      [...cell(id).querySelectorAll('app-alert')].find(
        (alert) => !alert.closest('app-sighting-comments'),
      ) ?? null
    );
  }

  function commentsOf(id: string): HTMLElement {
    const section = cell(id).querySelector<HTMLElement>('app-sighting-comments');

    if (!section) throw new Error(`No comments section in ${id}`);

    return section;
  }

  function commentItemsOf(id: string): HTMLElement[] {
    return [...commentsOf(id).querySelectorAll<HTMLElement>('li.sighting-comments__item')];
  }

  it('shows the comments loading indicator while the sighting details are shown', async () => {
    const id = 'detail-comments-loading';

    await eventually(() => {
      expect(factRowsOf(id)).toHaveLength(7);
      expect(
        commentsOf(id)
          .querySelector('app-loading-indicator mat-progress-spinner')
          ?.getAttribute('aria-label'),
      ).toBe(label('sighting.comments.loading'));
      expect(textOf(commentsOf(id).querySelector('h2'))).toBe(label('sighting.comments.title'));
    });
  });

  it('shows the empty comments text as muted text, not an alert, below the add form', async () => {
    const id = 'detail-comments-empty';

    await eventually(() => {
      expect(textOf(commentsOf(id).querySelector('p.pw-text-muted'))).toBe(
        label('sighting.comments.empty'),
      );
      expect(commentsOf(id).querySelector('app-alert')).toBeNull();
      expect(commentsOf(id).querySelector('form.sighting-comments__add textarea')).not.toBeNull();
      expect(textOf(commentsOf(id).querySelector('h2'))).toBe(
        label('sighting.comments.titleWithCount', 0),
      );
    });
  });

  it('collapses the comments to the heading with the count and a "Show comments" toggle', async () => {
    const id = 'detail-comments-collapsed';

    await eventually(() => {
      const toggle = commentsOf(id).querySelector('button.sighting-comments__toggle');

      expect(textOf(toggle)).toBe(label('sighting.comments.expand'));
      expect(toggle?.getAttribute('aria-expanded')).toBe('false');
      expect(commentsOf(id).querySelector('.sighting-comments__body')?.hasAttribute('hidden')).toBe(
        true,
      );
      expect(textOf(commentsOf(id).querySelector('h2'))).toBe(
        label('sighting.comments.titleWithCount', 23),
      );
    });
  });

  it('shows own, other, edited and deleted comments with "Show older comments" inside the box', async () => {
    const id = 'detail-comments-list';

    await eventually(() => {
      const region = commentsOf(id).querySelector('.sighting-comments__list');
      const items = commentItemsOf(id);
      const showOlder = [...(region?.querySelectorAll('button') ?? [])].find(
        (button) => textOf(button) === label('sighting.comments.showOlder'),
      );

      expect(region?.getAttribute('role')).toBe('region');
      expect(region?.getAttribute('tabindex')).toBe('0');
      expect(items).toHaveLength(sinkCommentPageSize);
      expect(textOf(commentsOf(id).querySelector('h2'))).toBe(
        label('sighting.comments.titleWithCount', sinkCommentTotal),
      );
      expect(textOf(items[0].querySelector('.sighting-comments__text'))).toBe(sinkComments[0].text);
      expect(
        items.filter((item) =>
          [...item.querySelectorAll('button')].some(
            (button) => textOf(button) === label('sighting.comments.edit'),
          ),
        ),
      ).toEqual([items[0]]);
      expect(textOf(items[1].querySelector('.sighting-comments__edited'))).toBe(
        label('sighting.comments.edited'),
      );
      expect(textOf(items[2])).toBe(label('sighting.comments.deleted'));
      expect(items[2].querySelector('button')).toBeNull();
      expect(showOlder).toBeDefined();
      expect(factRowsOf(id)).toHaveLength(7);
    });
  });

  it('shows the comments load error with Try again and leaves the details alone', async () => {
    const id = 'detail-comments-error';

    await eventually(() => {
      expect(textOf(commentsOf(id).querySelector('app-alert[role="alert"]'))).toBe(
        label('sighting.comments.errors.generic'),
      );
      expect(
        [...commentsOf(id).querySelectorAll('button')].some(
          (button) => textOf(button) === label('sighting.comments.retry'),
        ),
      ).toBe(true);
      expect(factRowsOf(id)).toHaveLength(7);
    });
  });

  it('shows the comment cooldown alert with the seconds and keeps the typed text', async () => {
    const id = 'detail-comments-cooldown';

    await eventually(() => {
      expect(textOf(commentsOf(id).querySelector('form.sighting-comments__add app-alert'))).toBe(
        label('sighting.comments.errors.cooldown', sinkCommentCooldownSeconds),
      );
      expect(
        commentsOf(id).querySelector<HTMLTextAreaElement>('form.sighting-comments__add textarea')
          ?.value,
      ).toBe('Spotted it again near the fountain.');
      expect(commentItemsOf(id)).toHaveLength(sinkCommentPageSize);
    });
  });

  it('edits an own comment inline once Edit is pressed from the cell header', async () => {
    const id = 'detail-comments-editing';

    await eventually(() => expect(commentItemsOf(id)).toHaveLength(sinkCommentPageSize));

    expect(commentsOf(id).querySelector('.sighting-comments__edit')).toBeNull();
    expect(textOf(cell(id).querySelector('header button'))).toBe('Press Edit');

    await runManualOf(id);

    await eventually(() => {
      const field = commentItemsOf(id)[0].querySelector<HTMLTextAreaElement>(
        '.sighting-comments__edit textarea',
      );

      expect(field?.value).toBe(sinkComments[0].text);
      expect(document.activeElement).toBe(field);
      expect(
        [...commentItemsOf(id)[0].querySelectorAll('button')].map(textOf),
      ).toEqual([label('sighting.comments.cancel'), label('sighting.comments.save')]);
    });
  });

  it('takes no focus on load in any comments cell', async () => {
    await eventually(() =>
      expect(textOf(commentsOf('detail-comments-cooldown').querySelector('app-alert'))).not.toBe(''),
    );

    for (const section of root.querySelectorAll('[data-cell^="detail-comments-"] app-sighting-comments')) {
      expect(section.contains(document.activeElement)).toBe(false);
    }
  });

  function messageDialog(): HTMLElement | null {
    return document.querySelector<HTMLElement>('app-message-owner-dialog');
  }

  function contactButtonOf(id: string): HTMLButtonElement | null {
    return cell(id).querySelector<HTMLButtonElement>('button.sighting-detail__contact');
  }

  async function openMessageDialogOf(id: string): Promise<HTMLElement> {
    await eventually(() => expect(contactButtonOf(id)).not.toBeNull());
    cell(id).querySelector<HTMLButtonElement>('header button')?.click();

    let opened: HTMLElement | null = null;

    await eventually(() => {
      opened = messageDialog();
      expect(opened?.querySelector('textarea') ?? null).not.toBeNull();
    });

    return opened!;
  }

  it('offers "Message {owner}" on a sighting of someone else', async () => {
    await eventually(() => {
      expect(contactButtonOf('detail-loaded')?.getAttribute('aria-label')).toBe(
        label('sighting.messages.contactButton', sinkSightings[0].reporterDisplayName),
      );
    });
  });

  it('shows no message button on an own sighting', async () => {
    await eventually(() => {
      expect(factRowsOf('detail-message-own')).toHaveLength(7);
      expect(contactButtonOf('detail-message-own')).toBeNull();
    });
  });

  it('offers the Edit link in the header of an own sighting only', async () => {
    await eventually(() => {
      const edit = cell('detail-message-own').querySelector('app-page-card header a');

      expect(textOf(edit)).toBe(label('sighting.detail.edit'));
      expect(edit?.getAttribute('href')).toBe(`/sightings/${sinkOwnSighting.id}/edit`);
      expect(cell('detail-loaded').querySelector('app-page-card header a')).toBeNull();
    });
  });

  it('shows the editable edit page with the current photo, Remove and the allowed statuses', async () => {
    const id = 'edit-editable';

    await eventually(() => {
      const description = cell(id).querySelector<HTMLTextAreaElement>('textarea');

      expect(textOf(cell(id).querySelector('app-page-card h1'))).toBe(label('sighting.edit.title'));
      expect(description?.value).toBe(sinkEditableSighting.description);
      expect(description?.disabled).toBe(false);
      expect(
        cell(id).querySelector('img.edit-sighting__current-photo-image')?.getAttribute('src'),
      ).toBe(sinkPhotoUrl);
      expect(buttonOf(id, 'sighting.edit.removePhoto')).not.toBeNull();
      expect(cell(id).querySelector('dl')).toBeNull();
      expect(cell(id).querySelector('app-map-view')).toBeNull();
      expect(textOf(cell(id).querySelector('mat-select'))).toBe(label('sighting.status.spotted'));
    });
  });

  it('shows the locked description as disabled with the lock hint', async () => {
    const id = 'edit-description-locked';

    await eventually(() => {
      const description = cell(id).querySelector<HTMLTextAreaElement>('textarea');

      expect(description?.value).toBe(sinkLockedSighting.description);
      expect(description?.disabled).toBe(true);
      expect(textOf(cell(id).querySelectorAll('mat-form-field')[1]?.querySelector('mat-hint'))).toBe(
        label('sighting.edit.descriptionLocked'),
      );
      expect(cell(id).querySelector('img.edit-sighting__current-photo-image')).toBeNull();
    });
  });

  it('shows the cannot-edit alert and the Back link to someone who is not the owner', async () => {
    const id = 'edit-not-owner';

    await eventually(() => {
      expect(textOf(cell(id).querySelector('app-alert'))).toBe(label('sighting.edit.notOwner'));
      expect(cell(id).querySelector('form')).toBeNull();
      expect(textOf(cell(id).querySelector('mat-card-actions a'))).toBe(label('sighting.edit.back'));
    });
  });

  it('shows the removed alert and the Back link to the reporter of a removed sighting', async () => {
    const id = 'edit-removed';

    await eventually(() => {
      expect(textOf(cell(id).querySelector('app-alert'))).toBe(label('sighting.edit.errors.removed'));
      expect(cell(id).querySelector('form')).toBeNull();
      expect(textOf(cell(id).querySelector('mat-card-actions a'))).toBe(label('sighting.edit.back'));
    });
  });

  it('links the email icon to the existing conversation instead of the dialog', async () => {
    const id = 'detail-message-existing';

    await eventually(() => {
      const link = cell(id).querySelector<HTMLAnchorElement>('a.sighting-detail__contact');

      expect(link?.getAttribute('href')).toBe(
        `/messages/${sinkSightings[0].id}/${sinkContactThread.id}`,
      );
      expect(link?.getAttribute('aria-label')).toBe(
        label('sighting.messages.openConversation', sinkSightings[0].reporterDisplayName),
      );
      expect(contactButtonOf(id)).toBeNull();
    });
  });

  it('opens the message dialog with an empty field and no error', async () => {
    const dialog = await openMessageDialogOf('detail-message-dialog-open');

    expect(textOf(dialog.querySelector('[mat-dialog-title]'))).toBe(
      label('sighting.messages.dialog.title', sinkSightings[0].reporterDisplayName),
    );
    expect(dialog.querySelector('textarea')?.value).toBe('');
    expect(dialog.querySelector('mat-error app-field-errors')?.textContent?.trim() ?? '').toBe('');
    expect(dialog.querySelector('app-alert')).toBeNull();
  });

  it('opens the message dialog with the required error for a whitespace-only message', async () => {
    await openMessageDialogOf('detail-message-dialog-validation');

    await eventually(() => {
      expect(textOf(messageDialog()?.querySelector('mat-form-field mat-error'))).toBe(
        label('sighting.messages.validation.required'),
      );
    });
  });

  it('opens the message dialog in the sending state with Cancel disabled', async () => {
    await openMessageDialogOf('detail-message-dialog-sending');

    await eventually(() => {
      expect(
        messageDialog()?.querySelector('app-submit-button [aria-busy="true"] mat-progress-spinner'),
      ).not.toBeNull();
      expect(
        messageDialog()?.querySelector<HTMLButtonElement>('app-form-actions button[type="button"]')
          ?.disabled,
      ).toBe(true);
    });
  });

  it('opens the message dialog with the send failure and its reference', async () => {
    await openMessageDialogOf('detail-message-dialog-failure');

    await eventually(() => {
      const alert = messageDialog()?.querySelector('app-alert');

      expect(alert?.textContent).toContain(label('sighting.messages.errors.send'));
      expect(alert?.textContent).toContain(label('common.errorReference', sinkStartThreadTraceId));
    });
  });

  function listRowsOf(id: string): HTMLElement[] {
    return [...cell(id).querySelectorAll<HTMLElement>('li[app-sighting-row]')];
  }

  it('shows the locating list state with the filters and no request', async () => {
    await eventually(() => {
      expect(textOf(cell('list-locating').querySelector('app-loading-indicator'))).toBe(
        label('list.page.locating'),
      );
      expect(cell('list-locating').querySelector('app-sighting-filters')).not.toBeNull();
      expect(listRowsOf('list-locating')).toHaveLength(0);
    });
  });

  it('shows the location message and the map link when the location is denied', async () => {
    const id = 'list-location-denied';

    await eventually(() => {
      expect(textOf(cell(id).querySelector('app-alert'))).toBe(
        label('list.page.locationUnavailable'),
      );
      expect(
        [...cell(id).querySelectorAll('a')].some(
          (anchor) => textOf(anchor) === label('list.page.openMap'),
        ),
      ).toBe(true);
      expect(cell(id).querySelector('mat-paginator')).toBeNull();
    });
  });

  it('shows the spinner while the list request is pending', async () => {
    await eventually(() => {
      expect(
        cell('list-loading').querySelector('app-loading-indicator mat-progress-spinner'),
      ).not.toBeNull();
      expect(listRowsOf('list-loading')).toHaveLength(0);
    });
  });

  it('shows a row per fixture sighting with mixed criticalities and ages', async () => {
    const id = 'list-loaded';

    await eventually(() => {
      const rows = listRowsOf(id);

      expect(rows).toHaveLength(sinkSightings.length);
      expect(
        new Set(rows.map((row) => row.querySelector('app-criticality-badge')?.className)).size,
      ).toBe(3);
      expect(new Set(rows.map((row) => textOf(row.querySelector('time')))).size).toBe(
        sinkSightings.length,
      );
      expect(cell(id).querySelector('mat-paginator')).not.toBeNull();
    });
  });

  it('shows a thumbnail only in the list rows of sightings with a photo, keeping the photo label', async () => {
    const id = 'list-loaded';

    await eventually(() => {
      const photoLabel = label('sighting.row.hasPhoto');
      const rows = listRowsOf(id);
      const labelled = rows.filter(
        (row) => textOf(row.querySelector('.pw-visually-hidden')) === photoLabel,
      );
      const withThumbnail = rows.filter((row) => row.querySelector('.sighting-row__thumb img'));

      expect(labelled).toHaveLength(sinkSightings.filter((sighting) => sighting.hasPhoto).length);
      expect(labelled.length).toBeGreaterThan(0);
      expect(withThumbnail).toEqual(labelled);
      withThumbnail.forEach((row) => {
        const image = row.querySelector('.sighting-row__thumb img');

        expect(image?.getAttribute('src')).toBe(sinkPhotoUrl);
        expect(image?.getAttribute('alt')).toBe('');
        expect(row.querySelector('.sighting-row__thumb svg')).toBeNull();
      });
    });
  });

  it.each(['list-thumbnails-loading', 'list-thumbnails-error'])(
    'keeps the camera icon and no image in the photo rows of %s',
    async (id) => {
      await eventually(() => {
        const thumbs = listRowsOf(id)
          .map((row) => row.querySelector('.sighting-row__thumb'))
          .filter((thumb) => thumb !== null);

        expect(thumbs).toHaveLength(sinkSightings.filter((sighting) => sighting.hasPhoto).length);
        thumbs.forEach((thumb) => {
          expect(thumb.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
          expect(thumb.querySelector('img')).toBeNull();
        });
      });
    },
  );

  it('shows the second page of the paged fixtures after Next page', async () => {
    const id = 'list-second-page';

    await eventually(() => {
      expect(listRowsOf(id)).toHaveLength(sinkListSightings.length - 10);
      expect(textOf(cell(id).querySelector('.sighting-list__page-number'))).toContain(
        label('list.paginator.range', 2, Math.ceil(sinkListSightings.length / 10)),
      );
    });
  });

  it('shows the empty list text without a paginator', async () => {
    await eventually(() => {
      expect(cell('list-empty').textContent).toContain(label('list.page.empty', 10));
      expect(cell('list-empty').querySelector('mat-paginator')).toBeNull();
    });
  });

  it('shows the no-match text when the status chosen from the cell header matches nothing', async () => {
    const id = 'list-filtered-no-match';

    await eventually(() => expect(listRowsOf(id)).toHaveLength(sinkSightings.length));

    expect(textOf(cell(id).querySelector('header button'))).toBe('Choose Adopted');

    cell(id).querySelector<HTMLButtonElement>('header button')?.click();

    await eventually(() => {
      expect(cell(id).textContent).toContain(label('list.page.noMatch', 10));
      expect(listRowsOf(id)).toHaveLength(0);
    });
  });

  it('shows the list error as an alert with Try again', async () => {
    await eventually(() => {
      expect(textOf(cell('list-error').querySelector('app-alert[role="alert"]'))).toBe(
        label('list.page.error'),
      );
      expect(buttonOf('list-error', 'list.page.retry')).not.toBeNull();
    });
  });

  it('shows the read-only state', () => {
    const element = cell('read-only');

    expect(element.querySelector('input')).toBeNull();
    expect(element.textContent).toContain('jan@example.com');
    expect(element.textContent).toContain('Jan K');
  });

  it('shows My sightings items with a criticality badge in each meta line', async () => {
    await eventually(() => {
      const items = cell('read-only-my-sightings').querySelectorAll('app-my-sightings li');

      expect(items).toHaveLength(sinkSightings.length);
      items.forEach((item) => expect(item.querySelector('app-criticality-badge')).not.toBeNull());
      expect(
        [...items].filter(
          (item) => item.querySelector('.sighting-row__thumb img')?.getAttribute('src') === sinkPhotoUrl,
        ),
      ).toHaveLength(sinkSightings.filter((sighting) => sighting.hasPhoto).length);
      expect(
        new Set([...items].map((item) => item.querySelector('time')?.textContent?.trim())).size,
      ).toBe(sinkSightings.length);
    });
  });

  it('shows email and name as description list rows with Change password in the footer', () => {
    const element = cell('read-only');

    expect(element.querySelectorAll('dl > div > dt').length).toBe(2);
    expect(element.querySelectorAll('dl > div > dd').length).toBe(2);
    expect(element.querySelectorAll('mat-card-actions button').length).toBe(1);
  });

  it('shows the pristine edit state with Save disabled', async () => {
    await eventually(() => {
      const save = cell('edit-pristine').querySelector<HTMLButtonElement>(
        'app-submit-button button',
      );

      const cancel = cell('edit-pristine').querySelector<HTMLButtonElement>(
        'app-form-actions button[type="button"]',
      );

      expect(save).not.toBeNull();
      expect(save?.disabled).toBe(true);
      expect(cancel?.disabled).toBe(false);
      expect(cell('edit-pristine').querySelector('mat-card-actions button')).toBeNull();
    });
  });

  it('shows a client validation error in the name field', async () => {
    await eventually(() => {
      expect(textOf(cell('edit-client-error').querySelector('mat-form-field mat-error'))).not.toBe(
        '',
      );
    });
  });

  it('shows the DuplicateDisplayName server error in the name field', async () => {
    await eventually(() => {
      expect(
        textOf(cell('edit-duplicate-name').querySelector('mat-form-field mat-error')),
      ).not.toBe('');
    });
  });

  it('shows the form-level server error as an alert', async () => {
    await eventually(() => {
      expect(textOf(cell('edit-form-error').querySelector('app-alert[role="alert"]'))).not.toBe('');
    });

    const element = cell('edit-form-error');
    const alert = element.querySelector('form app-alert[role="alert"]');
    const actions = element.querySelector('form app-form-actions');

    expect(alert).not.toBeNull();
    expect(
      alert!.compareDocumentPosition(actions!) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(element.querySelectorAll('app-alert').length).toBe(1);
  });

  it('shows the saving state with a spinner in the submit button', async () => {
    await eventually(() => {
      expect(
        cell('saving').querySelector('app-submit-button [aria-busy="true"] mat-progress-spinner'),
      ).not.toBeNull();
      expect(
        cell('saving').querySelector<HTMLButtonElement>('app-form-actions button[type="button"]')
          ?.disabled,
      ).toBe(true);
    });
  });

  it('shows the saved notice and the new name', async () => {
    await eventually(() => {
      expect(textOf(cell('saved').querySelector('app-alert[role="status"]'))).not.toBe('');
      expect(cell('saved').textContent).toContain('Jan Kowalski');
    });
  });

  it('shows the password-changed notice after the stubbed dialog completes', async () => {
    await openDialogOf('password-changed');

    await eventually(() => {
      expect(textOf(cell('password-changed').querySelector('app-alert[role="status"]'))).not.toBe(
        '',
      );
    });
  });

  it('shows only the password notice after a name save followed by a password change', async () => {
    const element = cell('saved-then-password-changed');

    await eventually(() =>
      expect(element.querySelectorAll('app-alert[role="status"]').length).toBe(1),
    );

    const savedNotice = textOf(element.querySelector('app-alert'));

    await openDialogOf('saved-then-password-changed');

    await eventually(() => {
      expect(element.querySelectorAll('app-alert').length).toBe(1);
      expect(textOf(element.querySelector('app-alert'))).not.toBe(savedNotice);
    });
  });

  it('opens the dialog with three empty password fields', async () => {
    await openDialogOf('dialog-default');

    await eventually(() => {
      expect(dialog()?.querySelectorAll('input[type="password"]').length).toBe(3);
      expect(dialog()?.querySelector('mat-form-field mat-error')).toBeNull();
    });
  });

  it('opens the dialog with field errors', async () => {
    await openDialogOf('dialog-field-errors');

    await eventually(() => {
      expect(textOf(dialog()?.querySelector('mat-form-field mat-error'))).not.toBe('');
    });
  });

  it('opens the dialog with the wrong current password error and never calls the API', async () => {
    await openDialogOf('dialog-wrong-current');

    await eventually(() => {
      const firstField = dialog()?.querySelector('mat-form-field');

      expect(textOf(firstField?.querySelector('mat-error'))).not.toBe('');
    });
    TestBed.inject(HttpTestingController).verify();
  });

  it('opens the dialog in the busy state with a spinner', async () => {
    await openDialogOf('dialog-busy');

    await eventually(() => {
      expect(
        dialog()?.querySelector('app-submit-button [aria-busy="true"] mat-progress-spinner'),
      ).not.toBeNull();
      expect(
        dialog()?.querySelector<HTMLButtonElement>('app-form-actions button[type="button"]')
          ?.disabled,
      ).toBe(true);
    });
  });

  function threadRowsOf(id: string): HTMLAnchorElement[] {
    return [...cell(id).querySelectorAll<HTMLAnchorElement>('a.messages__thread')];
  }

  function bubblesOf(id: string): HTMLElement[] {
    return [...cell(id).querySelectorAll<HTMLElement>('li.message-thread__item')];
  }

  it('shows the threads loading indicator in the sidebar', async () => {
    await eventually(() => {
      expect(
        cell('messages-loading')
          .querySelector('nav app-loading-indicator mat-progress-spinner')
          ?.getAttribute('aria-label'),
      ).toBe(label('messages.inbox.loading'));
      expect(threadRowsOf('messages-loading')).toHaveLength(0);
    });
  });

  it('shows the empty threads text as muted text and no pane prompt', async () => {
    await eventually(() => {
      expect(textOf(cell('messages-empty').querySelector('nav p.pw-text-muted'))).toBe(
        label('messages.inbox.empty'),
      );
      expect(cell('messages-empty').querySelector('.messages__prompt')).toBeNull();
    });
  });

  it('shows the threads error with Try again', async () => {
    await eventually(() => {
      expect(textOf(cell('messages-error').querySelector('nav app-alert'))).toBe(
        label('messages.inbox.error'),
      );
      expect(buttonOf('messages-error', 'messages.inbox.retry')).not.toBeNull();
    });
  });

  it('shows the first page of threads with "Show more" and the pane prompt', async () => {
    await eventually(() => {
      const rows = threadRowsOf('messages-list');

      expect(rows).toHaveLength(sinkInboxPageSize);
      expect(textOf(rows[0].querySelector('.messages__counterpart'))).toBe(
        sinkThreads[0].counterpartDisplayName,
      );
      expect(textOf(rows[1].querySelector('.messages__sighting'))).toBe(label('sighting.unnamed'));
      expect(buttonOf('messages-list', 'messages.inbox.showMore')).not.toBeNull();
      expect(cell('messages-list').querySelector('app-page-card header button')).toBe(
        buttonOf('messages-list', 'messages.inbox.refresh'),
      );
      expect(textOf(cell('messages-list').querySelector('.messages__prompt'))).toBe(
        label('messages.pane.empty'),
      );
      expect(cell('messages-list').querySelector('app-message-thread')).toBeNull();
    });
  });

  it('marks the unread threads with a dot, bold text and a hidden label', async () => {
    await eventually(() => {
      const rows = threadRowsOf('messages-list');
      const unread = rows.filter((row) => row.classList.contains('messages__thread--unread'));

      expect(unread).toEqual(rows.slice(0, 3));
      expect(rows[0].querySelector('.messages__unread-dot')?.getAttribute('aria-hidden')).toBe(
        'true',
      );
      expect(textOf(rows[0].querySelector('.pw-visually-hidden'))).toBe(
        label('messages.inbox.unread'),
      );
      expect(rows[3].querySelector('.messages__unread-dot')).toBeNull();
      expect(rows[3].querySelector('.pw-visually-hidden')).toBeNull();
    });
  });

  it('clears the unread mark of the chosen thread once it is read', async () => {
    await eventually(() => {
      const rows = threadRowsOf('messages-thread');

      expect(rows[0].classList).not.toContain('messages__thread--unread');
      expect(rows[0].querySelector('.messages__unread-dot')).toBeNull();
      expect(rows[1].classList).toContain('messages__thread--unread');
    });
  });

  it('shows the header messages button without a badge when nothing is unread', async () => {
    await eventually(() => {
      const link = cell('header-messages-read').querySelector('a.app-header__messages');

      expect(link?.getAttribute('aria-label')).toBe(label('header.messages'));
      expect(link?.querySelector('.messages-link__badge')).toBeNull();
    });
  });

  it('shows the unread count as a badge on the header messages button', async () => {
    await eventually(() => {
      for (const [id, count] of [
        ['header-messages-unread', 3],
        ['header-messages-unread-many', 128],
      ] as const) {
        const link = cell(id).querySelector('a.app-header__messages');
        const badge = link?.querySelector('.messages-link__badge');

        expect(link?.getAttribute('aria-label')).toBe(label('header.messagesUnread', count));
        expect(textOf(badge)).toBe(String(count));
        expect(badge?.getAttribute('aria-hidden')).toBe('true');
      }
    });
  });

  it('shows the chosen thread as bubbles, own ones marked, with "Show older messages" above them', async () => {
    const id = 'messages-thread';

    await eventually(() => {
      const bubbles = bubblesOf(id);
      const older = buttonOf(id, 'sighting.messages.thread.showOlder');

      expect(bubbles).toHaveLength(sinkMessagePageSize);
      expect(bubbles.some((bubble) => bubble.classList.contains('message-thread__item--mine'))).toBe(
        true,
      );
      expect(bubbles.some((bubble) => !bubble.classList.contains('message-thread__item--mine'))).toBe(
        true,
      );
      expect(older).not.toBeNull();
      expect(older!.compareDocumentPosition(bubbles[0]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(threadRowsOf(id)[0].getAttribute('aria-current')).toBe('page');
      expect(textOf(cell(id).querySelector('app-message-thread h2'))).toBe(
        label('sighting.messages.thread.title', sinkThreads[0].counterpartDisplayName),
      );
      expect(textOf(cell(id).querySelector('a.message-thread__sighting'))).toBe(
        label('messages.chat.sightingLink', sinkThreads[0].sightingName),
      );
      expect(cell(id).querySelector('form.message-thread__reply textarea')).not.toBeNull();
    });
  });

  it('shows the thread loading indicator in the pane while the threads stay listed', async () => {
    await eventually(() => {
      expect(cell('messages-thread-loading').querySelector('app-message-thread app-loading-indicator')).not.toBeNull();
      expect(threadRowsOf('messages-thread-loading')).toHaveLength(sinkInboxPageSize);
    });
  });

  it('shows the thread error with Try again in the pane', async () => {
    await eventually(() => {
      expect(textOf(cell('messages-thread-error').querySelector('app-message-thread app-alert'))).toBe(
        label('sighting.messages.errors.generic'),
      );
      expect(bubblesOf('messages-thread-error')).toHaveLength(0);
    });
  });

  it('opens the chosen thread in the full screen popup from the cell header', async () => {
    const id = 'messages-thread-fullscreen';

    await eventually(() => expect(bubblesOf(id)).toHaveLength(sinkMessagePageSize));
    cell(id).querySelector<HTMLButtonElement>('header button')?.click();
    await eventually(() => {
      const popup = document.querySelector('app-message-thread-dialog');

      expect(popup?.querySelectorAll('li.message-thread__item')).toHaveLength(sinkMessagePageSize);
      expect(textOf(popup?.querySelector('h2'))).toBe(
        label('sighting.messages.thread.title', sinkThreads[0].counterpartDisplayName),
      );
      expect(popup?.querySelector('button.message-thread__expand')?.getAttribute('aria-label')).toBe(
        label('messages.chat.close'),
      );
    });
  });

  it('renders the narrow cells with the thread list or the chosen conversation and its back link', async () => {
    await eventually(() => {
      expect(cell('messages-phone-list').querySelector('.messages--selected')).toBeNull();
      expect(threadRowsOf('messages-phone-list')).toHaveLength(sinkInboxPageSize);
      expect(cell('messages-phone-thread').querySelector('.messages--selected')).not.toBeNull();
      expect(textOf(cell('messages-phone-thread').querySelector('a.messages__back'))).toBe(
        label('messages.chat.back'),
      );
      expect(bubblesOf('messages-phone-thread')).toHaveLength(sinkMessagePageSize);
    });
  });

  function adminRowOf(id: string): HTMLAnchorElement | null {
    return cell(id).querySelector<HTMLAnchorElement>('a.messages__thread--admin');
  }

  function adminBubblesOf(id: string): HTMLElement[] {
    return [...cell(id).querySelectorAll<HTMLElement>('app-admin-thread li.message-thread__item')];
  }

  it('shows the pending warning banner with its text and both actions', async () => {
    const id = 'header-warning-banner';

    await eventually(() => {
      const banner = cell(id).querySelector('app-warning-banner app-alert');

      expect(banner?.classList).toContain('alert--warning');
      expect(textOf(banner?.querySelector('.warning-banner__title'))).toBe(
        label('moderation.warning.title'),
      );
      expect(textOf(banner?.querySelector('.warning-banner__text'))).toBe(sinkPendingWarning.text);
      expect(textOf(banner?.querySelector('a.warning-banner__open'))).toBe(
        label('moderation.warning.openConversation'),
      );
      expect(textOf(banner?.querySelector('app-submit-button button'))).toBe(
        label('moderation.warning.acknowledge'),
      );
    });
  });

  it('pins the admin conversation above the threads with its unread mark', async () => {
    const id = 'messages-admin-row';

    await eventually(() => {
      const row = adminRowOf(id);

      expect(textOf(row?.querySelector('.messages__counterpart'))).toBe(
        label('messages.admin.name'),
      );
      expect(row?.classList).toContain('messages__thread--unread');
      expect(row?.getAttribute('aria-current')).toBeNull();
      expect(threadRowsOf(id)).toHaveLength(sinkInboxPageSize + 1);
      expect(threadRowsOf(id)[0]).toBe(row);
      expect(adminRowOf('messages-list')).toBeNull();
    });
  });

  it('shows the admin conversation with labelled admin messages, own replies and an acknowledged warning', async () => {
    const id = 'messages-admin-thread';

    await eventually(() => {
      const bubbles = adminBubblesOf(id);
      const admin = bubbles.filter(
        (bubble) => !bubble.classList.contains('message-thread__item--mine'),
      );

      expect(bubbles).toHaveLength(sinkAdminMessages.length);
      expect(admin.length).toBeGreaterThan(0);
      expect(admin.length).toBeLessThan(bubbles.length);
      expect(textOf(admin[0].querySelector('.message-thread__sender'))).toBe(
        label('messages.admin.name'),
      );
      expect(textOf(cell(id).querySelector('.admin-thread__acknowledged'))).toBe(
        label('messages.admin.acknowledged'),
      );
      expect(buttonOf(id, 'moderation.warning.acknowledge')).toBeNull();
      expect(textOf(cell(id).querySelector('app-admin-thread h2'))).toBe(
        label('messages.admin.threadTitle'),
      );
      expect(adminRowOf(id)?.getAttribute('aria-current')).toBe('page');
      expect(cell(id).querySelector('form.message-thread__reply textarea')).not.toBeNull();
    });
  });

  it('shows an unacknowledged warning in the admin conversation with I understand', async () => {
    const id = 'messages-admin-thread-warning';

    await eventually(() => {
      const warning = cell(id).querySelector('li.admin-thread__item--warning');

      expect(adminBubblesOf(id)).toHaveLength(sinkAdminWarningMessages.length);
      expect(textOf(warning?.querySelector('.admin-thread__warning-label'))).toBe(
        label('messages.admin.warning'),
      );
      expect(textOf(warning?.querySelector('button'))).toBe(
        label('moderation.warning.acknowledge'),
      );
    });
  });

  it('shows the admin conversation error with Try again in the pane', async () => {
    const id = 'messages-admin-thread-error';

    await eventually(() => {
      expect(textOf(cell(id).querySelector('app-admin-thread app-error-retry app-alert'))).toBe(
        label('messages.admin.errors.load'),
      );
      expect(adminBubblesOf(id)).toHaveLength(0);
      expect(threadRowsOf(id)).toHaveLength(sinkInboxPageSize + 1);
    });
  });

  it('opens the admin conversation in the full screen popup from the cell header', async () => {
    const id = 'messages-admin-thread-fullscreen';

    await eventually(() => expect(adminBubblesOf(id)).toHaveLength(sinkAdminMessages.length));
    cell(id).querySelector<HTMLButtonElement>('header button')?.click();
    await eventually(() => {
      const popup = document.querySelector('app-admin-thread-dialog');

      expect(popup?.querySelectorAll('li.message-thread__item')).toHaveLength(
        sinkAdminMessages.length,
      );
      expect(textOf(popup?.querySelector('h2'))).toBe(label('messages.admin.threadTitle'));
      expect(popup?.querySelector('button.message-thread__expand')?.getAttribute('aria-label')).toBe(
        label('messages.chat.close'),
      );
    });
  });

  function moderationRowsOf(id: string): HTMLAnchorElement[] {
    return [...cell(id).querySelectorAll<HTMLAnchorElement>('a.messages__thread--moderation')];
  }

  it('pins the moderation conversations above the threads with their unread mark', async () => {
    const id = 'messages-moderation-list';

    await eventually(() => {
      const rows = moderationRowsOf(id);

      expect(textOf(cell(id).querySelector('.messages__moderation h2'))).toBe(
        label('messages.moderation.title'),
      );
      expect(rows.map((row) => textOf(row.querySelector('.messages__counterpart')))).toEqual(
        sinkAdminThreadItems.map((thread) => thread.displayName),
      );
      expect(rows.map((row) => row.classList.contains('messages__thread--unread'))).toEqual(
        sinkAdminThreadItems.map((thread) => thread.hasUnread),
      );
      expect(threadRowsOf(id)).toHaveLength(sinkAdminThreadItems.length + sinkInboxPageSize);
      expect(threadRowsOf(id)[0]).toBe(rows[0]);
      expect(cell(id).querySelector('a.messages__see-all')).toBeNull();
      expect(moderationRowsOf('messages-list')).toHaveLength(0);
    });
  });

  it('links to all moderation conversations when there are more', async () => {
    const id = 'messages-moderation-more';

    await eventually(() => {
      expect(moderationRowsOf(id).length).toBeLessThan(sinkModerationThreadTotal);
      expect(textOf(cell(id).querySelector('a.messages__see-all'))).toBe(
        label('messages.moderation.seeAll'),
      );
    });
  });

  it('shows the chosen moderation conversation with the member name and a moderation page link', async () => {
    const id = 'messages-moderation-thread';

    await eventually(() => {
      const selected = moderationRowsOf(id).find((row) => row.getAttribute('aria-current'));
      const moderated = sinkAdminThreadItems.find(
        (thread) => thread.userId === sinkModeratedUserId,
      );

      expect(textOf(selected?.querySelector('.messages__counterpart'))).toBe(
        moderated?.displayName,
      );
      expect(textOf(cell(id).querySelector('h2.messages__moderation-name'))).toBe(
        moderated?.displayName,
      );
      expect(textOf(cell(id).querySelector('a.messages__moderation-open'))).toBe(
        label('messages.moderation.openPage'),
      );
      expect(
        cell(id).querySelectorAll('app-admin-conversation li.message-thread__item'),
      ).toHaveLength(sinkAdminMessages.length);
      expect(cell(id).querySelector('button.admin-conversation__warn')).not.toBeNull();
    });
  });

  it('opens the moderation conversation in the full screen popup from the cell header', async () => {
    const id = 'messages-moderation-fullscreen';
    const moderated = sinkAdminThreadItems.find((thread) => thread.userId === sinkModeratedUserId);

    await eventually(() =>
      expect(
        cell(id).querySelectorAll('app-admin-conversation li.message-thread__item'),
      ).toHaveLength(sinkAdminMessages.length),
    );
    cell(id).querySelector<HTMLButtonElement>('header button')?.click();
    await eventually(() => {
      const popup = document.querySelector('app-admin-conversation-dialog');

      expect(popup?.querySelectorAll('li.message-thread__item')).toHaveLength(
        sinkAdminMessages.length,
      );
      expect(textOf(popup?.querySelector('h2'))).toBe(
        label('sighting.messages.thread.title', moderated?.displayName),
      );
      expect(popup?.querySelector('button.message-thread__expand')?.getAttribute('aria-label')).toBe(
        label('messages.chat.close'),
      );
      expect(popup?.querySelector('button.admin-conversation__warn')).not.toBeNull();
    });
  });

  it('shows the moderation error with Try again and keeps the threads', async () => {
    const id = 'messages-moderation-error';

    await eventually(() => {
      expect(
        textOf(cell(id).querySelector('.messages__moderation app-error-retry app-alert')),
      ).toBe(label('messages.moderation.error'));
      expect(moderationRowsOf(id)).toHaveLength(0);
      expect(threadRowsOf(id)).toHaveLength(sinkInboxPageSize);
    });
  });

  it('takes no focus on load in any messages cell', async () => {
    await eventually(() => expect(bubblesOf('messages-thread')).not.toHaveLength(0));

    const messagesCells = [...root.querySelectorAll('[data-cell^="messages-"]')];

    expect(messagesCells.some((element) => element.contains(document.activeElement))).toBe(false);
  });

  function headerButtonsOf(id: string): string[] {
    return [...cell(id).querySelectorAll('app-page-card header.page-card__header button')].map(textOf);
  }

  function removedNoticeOf(id: string): Element | null {
    return cell(id).querySelector('app-alert.sighting-detail__removed');
  }

  it('shows the Removed badge only in the My sightings row of the removed sighting', async () => {
    const id = 'read-only-my-sightings-removed';

    await eventually(() => {
      const items = [...cell(id).querySelectorAll('app-my-sightings li')];
      const badged = items.filter((item) => item.querySelector('app-removed-badge'));

      expect(items).toHaveLength(sinkSightings.length + 1);
      expect(badged).toEqual([items[0]]);
      expect(textOf(badged[0].querySelector('.sighting-row__name'))).toBe(
        sinkRemovedListSighting.name,
      );
      expect(textOf(badged[0].querySelector('.sighting-row__meta app-removed-badge'))).toBe(
        label('sighting.removed.badge'),
      );
    });
  });

  it('draws the removed sighting as a removed marker and badges its card once selected', async () => {
    const id = 'map-removed';

    await eventually(() => {
      const markers = mapOf(id).markers();
      const removed = markers.filter((marker) => marker.removed);

      expect(markers).toHaveLength(sinkSightings.length + 1);
      expect(removed.map((marker) => marker.id)).toEqual([sinkRemovedListSighting.id]);
      expect(removed[0].label).toBe(
        label(
          'map.markerLabelRemoved',
          sinkRemovedListSighting.name,
          label('sighting.criticality.needsHelpSoon'),
        ),
      );
    });

    expect(textOf(cell(id).querySelector('header button'))).toBe('Select the removed marker');
    expect(cell(id).querySelector('mat-card')).toBeNull();

    mapOf(id).markerSelect.emit(sinkRemovedListSighting.id);

    await eventually(() => {
      expect(textOf(cell(id).querySelector('mat-card h2'))).toBe(sinkRemovedListSighting.name);
      expect(textOf(cell(id).querySelector('mat-card app-removed-badge'))).toBe(
        label('sighting.removed.badge'),
      );
    });
  });

  it('offers the admin Remove after the map toggle on a sighting that is not removed', async () => {
    await eventually(() => {
      expect(headerButtonsOf('detail-admin')).toEqual([
        label('sighting.detail.showMap'),
        label('sighting.detail.remove'),
      ]);
      expect(removedNoticeOf('detail-admin')).toBeNull();
      expect(headerButtonsOf('detail-loaded')).toEqual([label('sighting.detail.showMap')]);
    });
  });

  it('opens the remove confirmation from the cell header', async () => {
    const id = 'detail-admin-remove-dialog';

    await eventually(() => expect(buttonOf(id, 'sighting.detail.remove')).not.toBeNull());
    cell(id).querySelector<HTMLButtonElement>('header button')?.click();

    await eventually(() => {
      const opened = document.querySelector('app-remove-sighting-dialog');

      expect(textOf(opened?.querySelector('[mat-dialog-title]'))).toBe(
        label('sighting.remove.confirmTitle'),
      );
      expect([...(opened?.querySelectorAll('button') ?? [])].map(textOf)).toEqual([
        label('sighting.remove.cancel'),
        label('sighting.remove.confirmAction'),
      ]);
    });
  });

  it('shows the admin the removed notice and Restore on a removed sighting', async () => {
    const id = 'detail-admin-removed';

    await eventually(() => {
      expect(textOf(removedNoticeOf(id))).toBe(label('sighting.removed.notice'));
      expect(removedNoticeOf(id)?.getAttribute('role')).toBe('status');
      expect(headerButtonsOf(id)).toEqual([
        label('sighting.detail.showMap'),
        label('sighting.detail.restore'),
      ]);
      expect(contactButtonOf(id)).toBeNull();
      expect(factRowsOf(id)).toHaveLength(7);
    });
  });

  it('shows the reporter a removed sighting with the notice, no Edit and read-only comments', async () => {
    const id = 'detail-removed-reporter';

    await eventually(() => {
      expect(headingOf(id)).toBe(sinkOwnRemovedSighting.name);
      expect(textOf(removedNoticeOf(id))).toBe(label('sighting.removed.notice'));
      expect(cell(id).querySelector('app-page-card header a')).toBeNull();
      expect(headerButtonsOf(id)).toEqual([label('sighting.detail.showMap')]);
      expect(commentItemsOf(id)).toHaveLength(sinkCommentPageSize);
      expect(commentsOf(id).querySelector('form')).toBeNull();
      expect(
        commentItemsOf(id).some((item) =>
          [...item.querySelectorAll('button')].some(
            (button) =>
              textOf(button) === label('sighting.comments.edit') ||
              textOf(button) === label('sighting.comments.delete'),
          ),
        ),
      ).toBe(false);
    });
  });

  it('keeps the thread of a removed sighting readable with the notice instead of the reply box', async () => {
    const id = 'messages-thread-removed';

    await eventually(() => {
      expect(bubblesOf(id)).toHaveLength(sinkMessagePageSize);
      expect(textOf(cell(id).querySelector('app-message-thread app-alert'))).toBe(
        label('sighting.messages.thread.removedNotice'),
      );
      expect(cell(id).querySelector('form.message-thread__reply')).toBeNull();
      expect(cell('messages-thread').querySelector('form.message-thread__reply')).not.toBeNull();
    });
  });

  it('offers the admin Moderate links beside the reporter and other comment authors only', async () => {
    const id = 'detail-admin-moderate';

    await eventually(() => {
      const reporterLink = cell(id).querySelector('a.sighting-detail__moderate');
      const commentLinks = [...commentsOf(id).querySelectorAll('a.sighting-comments__moderate')];
      const ownItem = commentItemsOf(id).find((item) =>
        [...item.querySelectorAll('button')].some(
          (button) => textOf(button) === label('sighting.comments.edit'),
        ),
      );

      expect(textOf(reporterLink)).toBe(label('sighting.detail.moderate'));
      expect(reporterLink?.getAttribute('href')).toBe(`/admin/users/${sinkModeratedUserId}`);
      expect(commentLinks.length).toBeGreaterThan(0);
      expect(ownItem).toBeDefined();
      expect(ownItem?.querySelector('a.sighting-comments__moderate')).toBeNull();
      expect(cell('detail-admin').querySelector('a.sighting-detail__moderate')).toBeNull();
      expect(cell('detail-comments-list').querySelector('a.sighting-comments__moderate')).toBeNull();
    });
  });

  it('shows the admin the hidden-by-ban notice with no contact button and read-only comments', async () => {
    const id = 'detail-admin-hidden-by-ban';

    await eventually(() => {
      expect(textOf(cell(id).querySelector('app-alert.sighting-detail__hidden'))).toBe(
        label('sighting.hiddenByBan.notice'),
      );
      expect(contactButtonOf(id)).toBeNull();
      expect(commentsOf(id).querySelector('form')).toBeNull();
      expect(cell('detail-admin-moderate').querySelector('app-alert.sighting-detail__hidden')).toBeNull();
    });
  });

  function adminRowsOf(id: string, list: 'threads' | 'users'): HTMLAnchorElement[] {
    return [...cell(id).querySelectorAll<HTMLAnchorElement>(`.admin-users__${list} a.admin-users__row`)];
  }

  it('shows the moderation lists loading', async () => {
    const id = 'admin-users-loading';

    await eventually(() => {
      expect(headingOf(id)).toBe(label('admin.users.title'));
      expect(cell(id).querySelectorAll('app-loading-indicator')).toHaveLength(2);
    });
  });

  it('shows the conversations unread first and the users with their badges', async () => {
    const id = 'admin-users-list';

    await eventually(() => {
      const threads = adminRowsOf(id, 'threads');
      const users = adminRowsOf(id, 'users');

      expect(threads).toHaveLength(sinkAdminThreadItems.length);
      expect(threads[0].classList).toContain('admin-users__row--unread');
      expect(users).toHaveLength(sinkAdminUserItems.length);
      expect(cell(id).querySelector('.user-badges__badge--admin')).not.toBeNull();
      expect(cell(id).querySelectorAll('.user-badges__badge--banned')).toHaveLength(2);
      expect(textOf(cell(id).querySelector('#admin-users-page-size-label'))).toBe(
        label('admin.users.perPage'),
      );
      expect(textOf(cell(id).querySelector('.admin-users__page-number'))).toBe(
        label('list.paginator.range', 1, 1),
      );
      expect(cell(id).querySelector('.admin-users__pager mat-paginator')).not.toBeNull();
    });
  });

  it('shows the empty moderation lists', async () => {
    const id = 'admin-users-empty';

    await eventually(() => {
      expect([...cell(id).querySelectorAll('app-alert')].map(textOf)).toEqual([
        label('admin.users.noConversations'),
        label('admin.users.empty'),
      ]);
      expect(cell(id).querySelector('.admin-users__pager')).toBeNull();
    });
  });

  it('shows Try again for each failed moderation list', async () => {
    const id = 'admin-users-error';

    await eventually(() => expect(cell(id).querySelectorAll('app-error-retry')).toHaveLength(2));
  });

  it('shows a member without a ban with Ban, the counts, the history and Send as warning', async () => {
    const id = 'admin-user-active';

    await eventually(() => {
      expect(headingOf(id)).toBe('Ola N');
      expect(headerButtonsOf(id)).toEqual([
        label('messages.inbox.refresh'),
        label('admin.user.ban'),
      ]);
      expect(textOf(cell(id).querySelector('.admin-user__warnings'))).toBe(
        label('admin.user.warningCounts', 2, 1),
      );
      expect(cell(id).querySelectorAll('li.admin-user__ban-item')).toHaveLength(1);
      expect(cell(id).querySelector('button.admin-conversation__warn')).not.toBeNull();
      expect(cell(id).querySelectorAll('li.message-thread__item').length).toBeGreaterThan(0);
    });
  });

  it('shows a banned member with the active ban and Unban', async () => {
    const id = 'admin-user-banned';

    await eventually(() => {
      expect(headerButtonsOf(id)).toEqual([
        label('messages.inbox.refresh'),
        label('admin.user.changeBan'),
        label('admin.user.unban'),
      ]);
      expect(textOf(cell(id).querySelector('.admin-user__ban-reason'))).toBe(
        label('admin.user.reason', sinkBanReason),
      );
      expect(textOf(cell(id).querySelector('.admin-user__ban-state'))).toMatch(/^Banned until /);
      expect(cell(id).querySelector('.admin-user__ban')?.classList).toContain('alert--danger');
      expect(cell(id).querySelector('.user-badges__badge--banned')).toBeNull();
    });
  });

  it('shows a permanently banned member', async () => {
    const id = 'admin-user-banned-permanent';

    await eventually(() =>
      expect(textOf(cell(id).querySelector('.admin-user__ban-state'))).toBe(
        label('admin.badge.bannedPermanently'),
      ),
    );
  });

  it('shows an admin account without Ban or the conversation', async () => {
    const id = 'admin-user-admin-target';

    await eventually(() => {
      expect(headerButtonsOf(id)).toEqual([label('messages.inbox.refresh')]);
      expect(textOf(cell(id).querySelector('.admin-user__admin-target'))).toBe(
        label('admin.errors.cannotModerateAdmin'),
      );
      expect(cell(id).querySelector('app-admin-conversation')).toBeNull();
    });
  });

  it('opens the ban dialog from the cell header', async () => {
    const id = 'admin-ban-dialog';

    await eventually(() =>
      expect(headerButtonsOf(id)).toEqual([
        label('messages.inbox.refresh'),
        label('admin.user.ban'),
      ]),
    );
    cell(id).querySelector<HTMLButtonElement>('button.admin-user__ban-button')?.click();

    await eventually(() => {
      const opened = document.querySelector('app-ban-dialog');

      expect(textOf(opened?.querySelector('[mat-dialog-title]'))).toBe(
        label('admin.ban.title', 'Ola N'),
      );
      expect(opened?.querySelector('input.mat-datepicker-input')).not.toBeNull();
      expect(opened?.querySelector('mat-datepicker-toggle button')).not.toBeNull();
      expect(opened?.querySelector('mat-checkbox')).not.toBeNull();
      expect([...(opened?.querySelectorAll('mat-dialog-actions button') ?? [])].map(textOf)).toEqual([
        label('admin.ban.cancel'),
        label('admin.ban.submit'),
      ]);
    });
  });
});
