import { Component, DestroyRef, ElementRef, computed, inject, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { filter } from 'rxjs/operators';
import { MockAuthService } from '../services/auth.service';
import { ThemeService } from '../services/theme.service';
import { NotificationWatcherService } from '../services/notification-watcher.service';
import { MAX_TOASTS, ToastService } from '../services/toast.service';
import { ToastContainerComponent } from '../ui/toast-container.component';
import { notificationKind } from '../ui/notification-kinds';
import { Notification } from '../models/order.models';

interface NavItem {
  label: string;
  link: string;
  icon: string;
}

// Each destination has its own icon (styles.css), so no two features share a symbol.
const CUSTOMER_NAV: NavItem[] = [
  { label: 'Dashboard', link: '/dashboard', icon: 'var(--tp-icon-grid)' },
  { label: 'Portfolio', link: '/portfolio', icon: 'var(--tp-icon-briefcase)' },
  { label: 'Positions', link: '/positions', icon: 'var(--tp-icon-target)' },
  { label: 'Holdings', link: '/holdings', icon: 'var(--tp-icon-vault)' },
  { label: 'Watchlist', link: '/watchlist', icon: 'var(--tp-icon-eye)' },
  { label: 'Price alerts', link: '/price-alerts', icon: 'var(--tp-icon-bell)' },
  { label: 'Place order', link: '/orders/new', icon: 'var(--tp-icon-order)' },
  { label: 'Orders', link: '/orders/history', icon: 'var(--tp-icon-receipt)' },
  { label: 'Strategies', link: '/strategies', icon: 'var(--tp-icon-zap)' },
  { label: 'Advisor', link: '/advisor', icon: 'var(--tp-icon-bulb)' },
  { label: 'Verification', link: '/kyc-submission', icon: 'var(--tp-icon-shield)' }
];

const ADMIN_NAV: NavItem[] = [
  { label: 'Overview', link: '/admin/dashboard', icon: 'var(--tp-icon-gauge)' },
  { label: 'KYC review', link: '/admin/kyc-review', icon: 'var(--tp-icon-id-card)' },
  { label: 'Customers', link: '/admin/customers', icon: 'var(--tp-icon-users)' },
  { label: 'Service health', link: '/admin/health', icon: 'var(--tp-icon-pulse)' }
];

/** Account menu under the avatar in the top bar; Sign out is always added after these. */
const CUSTOMER_ACCOUNT_MENU: NavItem[] = [
  { label: 'Settings', link: '/settings', icon: 'var(--tp-icon-settings)' },
  { label: 'Manage funds', link: '/funds', icon: 'var(--tp-icon-wallet)' }
];

const SIDEBAR_COLLAPSED_KEY = 'sidebar_collapsed';

function readCollapsed(): boolean {
  try {
    return localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === 'true';
  } catch {
    return false;
  }
}

/**
 * Frame for every signed-in screen: sidebar navigation (behind a hamburger
 * button on narrow screens), a top bar with (left to right) the notifications bell,
 * the theme toggle and an account menu (settings, funds, sign-out), and the
 * routed page. Styles live in styles.css under "App shell" (`sh-`).
 * For a customer it also raises a toast for every new notification, whatever
 * their alert channel: Push is the toast alone, Email and SMS add a message.
 */
@Component({
  selector: 'app-shell',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, ToastContainerComponent],
  host: {
    '(document:click)': 'closeMenuOnOutsideClick($event)',
    '(document:keydown.escape)': 'closeMenuOnEscape()'
  },
  template: `
    <button type="button" class="sh-skip" (click)="focusMain()">Skip to main content</button>

    <div class="sh" [class.is-collapsed]="collapsed()" [class.is-nav-open]="navOpen()">
      <aside class="sh-sidebar">
        <div class="sh-sidebar-head">
          <a class="sh-brand" [routerLink]="navItems()[0].link" aria-label="S.W.A.G, Stocks Wealth Assets and Growth">
            <svg class="swag-logo" viewBox="0 0 32 32" aria-hidden="true" focusable="false">
              <rect class="swag-logo-tile" width="32" height="32" rx="2" />
              <rect class="swag-logo-bar" x="6" y="19" width="5" height="7" />
              <rect class="swag-logo-bar" x="13.5" y="13" width="5" height="13" />
              <rect class="swag-logo-bar" x="21" y="6" width="5" height="20" />
            </svg>
            <span class="sh-brand-name" aria-hidden="true">
              <span class="sh-brand-word swag-wordmark">S<span class="swag-dot">.</span>W<span class="swag-dot">.</span>A<span class="swag-dot">.</span>G</span>
              <span class="sh-brand-tagline">Stocks Wealth Assets and Growth</span>
            </span>
          </a>
          <button
            type="button"
            class="sh-collapse"
            data-testid="nav-collapse"
            aria-controls="sh-main-nav"
            [attr.aria-expanded]="!collapsed()"
            [attr.aria-label]="collapsed() ? 'Expand navigation' : 'Collapse navigation'"
            [attr.title]="collapsed() ? 'Expand navigation' : 'Collapse navigation'"
            (click)="toggleCollapsed()"
          ></button>
          <!-- Narrow screens only: opens and closes the navigation list. -->
          <button
            #burger
            type="button"
            class="sh-burger"
            data-testid="nav-burger"
            aria-controls="sh-main-nav"
            [attr.aria-expanded]="navOpen()"
            [attr.aria-label]="navOpen() ? 'Close menu' : 'Open menu'"
            (click)="navOpen.set(!navOpen())"
          >
            <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
              @if (navOpen()) {
                <path d="M6 6l12 12M18 6L6 18" />
              } @else {
                <path d="M4 7h16M4 12h16M4 17h16" />
              }
            </svg>
          </button>
        </div>
        <nav id="sh-main-nav" class="sh-nav-wrap" aria-label="Main">
          <ul class="sh-nav">
            @for (item of navItems(); track item.link) {
              <li>
                <a
                  class="sh-nav-link"
                  [routerLink]="item.link"
                  [attr.data-testid]="'nav' + item.link.split('/').join('-')"
                  routerLinkActive="is-active"
                  ariaCurrentWhenActive="page"
                  [style.--icon]="item.icon"
                  [attr.title]="collapsed() ? item.label : null"
                  ><span class="sh-nav-label">{{ item.label }}</span></a
                >
              </li>
            }
          </ul>
        </nav>
      </aside>

      <div class="sh-workspace">
        <header class="sh-topbar">
          <span class="sh-topbar-brand swag-wordmark" aria-hidden="true">S<span class="swag-dot">.</span>W<span class="swag-dot">.</span>A<span class="swag-dot">.</span>G</span>
          <div class="sh-tools">
            @if (!isAdmin()) {
              <a
                class="sh-icon-btn sh-bell"
                routerLink="/notifications"
                data-testid="nav-notifications"
                routerLinkActive="is-active"
                ariaCurrentWhenActive="page"
                aria-label="Notifications"
                title="Notifications"
              ></a>
            }
            <button
              type="button"
              class="sh-icon-btn"
              [class.is-dark]="theme.theme() === 'dark'"
              [attr.aria-label]="theme.theme() === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'"
              (click)="theme.toggle()"
            ></button>
            <div #account class="sh-account">
              <button
                #accountTrigger
                type="button"
                class="sh-account-trigger"
                data-testid="account-menu"
                [attr.aria-expanded]="menuOpen()"
                [attr.aria-controls]="menuOpen() ? 'sh-account-menu' : null"
                (click)="toggleMenu()"
              >
                <span class="sh-avatar" aria-hidden="true"></span>
                <span class="sh-who">
                  <span class="sh-name" data-testid="shell-username">{{ username() }}</span>
                  <span class="sh-role" data-testid="shell-role">{{ roleLabel() }}</span>
                </span>
                <span class="sh-caret" aria-hidden="true"></span>
              </button>
              @if (menuOpen()) {
                <ul id="sh-account-menu" class="sh-menu">
                  @for (item of accountMenu(); track item.link) {
                    <li>
                      <a
                        class="sh-menu-item"
                        [routerLink]="item.link"
                        [attr.data-testid]="'nav' + item.link.split('/').join('-')"
                        routerLinkActive="is-active"
                        ariaCurrentWhenActive="page"
                        [style.--icon]="item.icon"
                        (click)="menuOpen.set(false)"
                        >{{ item.label }}</a
                      >
                    </li>
                  }
                  @if (isAuthenticated()) {
                    @if (accountMenu().length) {
                      <li class="sh-menu-divider" role="separator"></li>
                    }
                    <li>
                      <button
                        type="button"
                        class="sh-menu-item"
                        data-testid="nav-sign-out"
                        style="--icon: var(--tp-icon-logout)"
                        (click)="signOut()"
                      >
                        Sign out
                      </button>
                    </li>
                  }
                </ul>
              }
            </div>
          </div>
        </header>

        <main #main id="main" class="sh-main" tabindex="-1">
          <router-outlet />
        </main>
      </div>
    </div>

    <app-toast-container />
  `
})
export class AppShellComponent {
  private readonly authService = inject(MockAuthService);
  private readonly router = inject(Router);
  protected readonly theme = inject(ThemeService);
  private readonly main = viewChild.required<ElementRef<HTMLElement>>('main');
  private readonly account = viewChild.required<ElementRef<HTMLElement>>('account');
  private readonly accountTrigger = viewChild.required<ElementRef<HTMLButtonElement>>('accountTrigger');
  private readonly burger = viewChild.required<ElementRef<HTMLButtonElement>>('burger');

  private readonly user = this.authService.currentUser$;
  // Navigation/role label must follow the JWT `roles` claim (in-memory),
  // not the `current_user` localStorage cache, so editing localStorage
  // cannot reveal the admin navigation.
  protected readonly isAdmin = computed(() => this.authService.isAdmin());

  // Reads the session signal, so the sign-out button disappears as soon as
  // the session is cleared.
  protected readonly isAuthenticated = computed(() => this.authService.isAuthenticated());

  protected readonly navItems = computed(() => (this.isAdmin() ? ADMIN_NAV : CUSTOMER_NAV));
  /** Admins have no settings or funds pages, so their menu is just Sign out. */
  protected readonly accountMenu = computed(() => (this.isAdmin() ? [] : CUSTOMER_ACCOUNT_MENU));
  protected readonly username = computed(() => this.user()?.username ?? '');
  protected readonly roleLabel = computed(() => {
    if (this.isAdmin()) {
      return 'Administrator';
    }
    return 'Customer';
  });

  private readonly toasts = inject(ToastService);

  protected readonly menuOpen = signal(false);

  /** Navigation list open on narrow screens (hamburger); closes after every navigation. */
  protected readonly navOpen = signal(false);

  /** Sidebar collapsed to a thin strip (wide screens only); remembered per browser. */
  protected readonly collapsed = signal(readCollapsed());

  constructor() {
    if (!this.authService.isAdmin()) {
      inject(NotificationWatcherService)
        .watch()
        .pipe(takeUntilDestroyed())
        .subscribe((fresh) => this.toastNew(fresh));
    }
    inject(DestroyRef).onDestroy(() => this.toasts.clear());
    this.router.events
      .pipe(filter((event) => event instanceof NavigationEnd), takeUntilDestroyed())
      .subscribe(() => this.navOpen.set(false));
  }

  protected toggleCollapsed(): void {
    this.collapsed.update((value) => !value);
    try {
      localStorage.setItem(SIDEBAR_COLLAPSED_KEY, String(this.collapsed()));
    } catch {
      // Storage unavailable (private mode etc.): the toggle still works for this session.
    }
  }

  protected toggleMenu(): void {
    this.menuOpen.update((open) => !open);
  }

  protected closeMenuOnOutsideClick(event: MouseEvent): void {
    if (this.menuOpen() && !this.account().nativeElement.contains(event.target as Node)) {
      this.menuOpen.set(false);
    }
  }

  /** Esc closes the menu and returns focus to the avatar button that opened it. */
  protected closeMenuOnEscape(): void {
    if (this.menuOpen()) {
      this.menuOpen.set(false);
      this.accountTrigger().nativeElement.focus();
    } else if (this.navOpen()) {
      this.navOpen.set(false);
      this.burger().nativeElement.focus();
    }
  }

  protected focusMain(): void {
    this.main().nativeElement.focus();
  }

  /** One toast each, oldest first so the newest ends on top; a burst collapses into a summary. */
  private toastNew(fresh: Notification[]): void {
    const shown = fresh.length > MAX_TOASTS ? fresh.slice(-(MAX_TOASTS - 1)) : fresh;
    const hidden = fresh.length - shown.length;
    if (hidden > 0) {
      this.toasts.show({
        tone: 'accent',
        icon: notificationKind({ type: 'PRICE_ALERT' }).icon,
        kind: 'Notifications',
        title: `${hidden} more new notifications`,
        message: 'Open your inbox to see them all.'
      });
    }
    for (const notification of shown) {
      const kind = notificationKind(notification);
      this.toasts.show({
        tone: kind.tone,
        icon: kind.icon,
        kind: kind.label,
        title: notification.title,
        message: notification.message
      });
    }
  }

  protected signOut(): void {
    this.menuOpen.set(false);
    this.toasts.clear();
    this.authService.logout();
    this.router.navigate(['/login']);
  }
}
