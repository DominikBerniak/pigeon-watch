import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { takeUntilDestroyed, toObservable, toSignal } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatMenu, MatMenuItem, MatMenuTrigger } from '@angular/material/menu';
import {
  ActivatedRouteSnapshot,
  Data,
  NavigationEnd,
  Router,
  RouterLink,
  RouterOutlet,
} from '@angular/router';
import { distinctUntilChanged, filter, map } from 'rxjs';
import { SessionService } from './core/auth/session.service';
import { ConfigurationService } from './core/configuration/configuration.service';
import { MessagesLink } from './core/messages/messages-link/messages-link';
import { UnreadCountService } from './core/messages/unread-count.service';
import { PendingWarningService } from './core/moderation/pending-warning.service';
import { WarningBanner } from './core/moderation/warning-banner/warning-banner';
import { TranslatePipe } from './core/resources/translate.pipe';
import { WarmupPanel } from './core/warmup/warmup-panel/warmup-panel';
import { Brand } from './shared/ui/brand/brand';
import { Icon } from './shared/ui/icon/icon';
import { LanguageMenu } from './shared/ui/language-menu/language-menu';
import { Tooltip } from './shared/ui/tooltip/tooltip';

@Component({
  imports: [
    Brand,
    Icon,
    LanguageMenu,
    MatButtonModule,
    MatMenu,
    MatMenuItem,
    MatMenuTrigger,
    MessagesLink,
    RouterLink,
    RouterOutlet,
    Tooltip,
    TranslatePipe,
    WarmupPanel,
    WarningBanner,
  ],
  selector: 'app-root',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './app.scss',
  templateUrl: './app.html',
})
export class App {
  private readonly session = inject(SessionService);
  private readonly router = inject(Router);
  private readonly unreadThreads = inject(UnreadCountService);
  private readonly configuration = inject(ConfigurationService);
  private readonly pendingWarnings = inject(PendingWarningService);

  protected readonly currentUser = this.session.currentUser;
  protected readonly isAdmin = this.session.isAdmin;
  protected readonly pendingWarning = computed(
    () => this.configuration.generalConfig()?.pendingWarning ?? null,
  );
  protected readonly unreadCount = this.unreadThreads.count;
  private readonly routeData = toSignal(
    this.router.events.pipe(
      filter((event) => event instanceof NavigationEnd),
      map(() => leafData(this.router.routerState.snapshot.root)),
    ),
    { initialValue: {} as Data },
  );
  protected readonly layout = computed(() => layoutOf(this.routeData()));
  protected readonly fill = computed(() => this.routeData()['fill'] === true);
  protected readonly fillFromXl = computed(() => this.routeData()['fill'] === 'xl');

  constructor() {
    toObservable(this.currentUser)
      .pipe(
        map((user) => user?.id ?? null),
        distinctUntilChanged(),
        takeUntilDestroyed(),
      )
      .subscribe((userId) => {
        if (userId === null) {
          this.unreadThreads.clear();
          this.pendingWarnings.stop();

          return;
        }

        this.unreadThreads.start();
        this.pendingWarnings.start();
      });
    this.router.events
      .pipe(
        filter((event) => event instanceof NavigationEnd),
        takeUntilDestroyed(),
      )
      .subscribe(() => {
        this.unreadThreads.navigated();
        this.pendingWarnings.navigated();
      });
  }

  protected logout(): void {
    this.session.logout();
  }
}

type Layout = 'wide' | 'roomy';

function leafData(root: ActivatedRouteSnapshot): Data {
  let route = root;

  while (route.firstChild) route = route.firstChild;

  return route.data;
}

function layoutOf(data: Data): Layout | null {
  const layout = data['layout'];

  return layout === 'wide' || layout === 'roomy' ? layout : null;
}
