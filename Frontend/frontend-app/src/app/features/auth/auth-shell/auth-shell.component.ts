import { Component, ElementRef, input, viewChild } from '@angular/core';
import { AuthShowcaseComponent } from './auth-showcase.component';

/**
 * Shared frame for the sign-in and registration screens, and the first thing
 * a visitor sees. On wide screens the form column sits on the left and the
 * S.W.A.G hero fills the right; below that the hero is dropped, the brand
 * moves above the form and the form becomes a single card. Purely
 * presentational - it knows nothing about authentication.
 *
 * `wide` (registration) gives the form most of the width and a compact hero
 * pinned to the top of a narrower panel, so a long form fits on a laptop
 * screen without scrolling.
 */
@Component({
  selector: 'app-auth-shell',
  imports: [AuthShowcaseComponent],
  host: {
    '[class.is-wide]': 'wide()'
  },
  template: `
    <div class="auth-page">
      <main class="auth-main">
        <div class="auth-brand">
          <svg class="swag-logo auth-logo" viewBox="0 0 32 32" aria-hidden="true" focusable="false">
            <rect class="swag-logo-tile" width="32" height="32" rx="2" />
            <rect class="swag-logo-bar" x="6" y="19" width="5" height="7" />
            <rect class="swag-logo-bar" x="13.5" y="13" width="5" height="13" />
            <rect class="swag-logo-bar" x="21" y="6" width="5" height="20" />
          </svg>
          <span class="auth-brand-text">
            <span class="swag-wordmark auth-wordmark">S<span class="swag-dot">.</span>W<span class="swag-dot">.</span>A<span class="swag-dot">.</span>G</span>
            <span class="auth-tagline">Stocks Wealth Assets and Growth</span>
          </span>
        </div>

        <section class="auth-card" aria-labelledby="auth-heading">
          <div class="auth-header">
            <h1 #headingEl id="auth-heading" class="auth-title" tabindex="-1">{{ heading() }}</h1>
            @if (subtitle(); as text) {
              <p class="auth-subtitle">{{ text }}</p>
            }
          </div>
          <ng-content />
        </section>
      </main>

      <aside class="auth-aside" aria-label="About S.W.A.G">
        <app-auth-showcase [compact]="wide()" />
      </aside>
    </div>
  `,
  styles: [`
    :host {
      display: block;
    }

    .auth-page {
      min-height: 100vh;
      min-height: 100dvh;
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      color: var(--tp-text);
      color-scheme: var(--tp-color-scheme);
      background-color: var(--tp-bg);
    }

    .auth-main {
      display: flex;
      flex-direction: column;
      gap: 1.5rem;
      padding: 1.5rem 1rem 2rem;
    }

    .auth-brand,
    .auth-card {
      width: 100%;
      max-width: 27rem;
      margin: 0 auto;
    }

    .auth-brand {
      display: flex;
      align-items: center;
      gap: 0.875rem;
    }

    .auth-logo {
      width: 2.5rem;
      height: 2.5rem;
    }

    .auth-brand-text {
      display: flex;
      flex-direction: column;
      gap: 0.375rem;
      min-width: 0;
    }

    .auth-wordmark {
      font-size: 1.125rem;
    }

    .auth-tagline {
      font-size: 0.625rem;
      font-weight: 700;
      letter-spacing: 0.1em;
      text-transform: uppercase;
      color: var(--tp-text-muted);
    }

    .auth-card {
      padding: 1.5rem 1.25rem;
      background-color: var(--tp-surface);
      border: 1px solid var(--tp-border-strong);
      border-top: 3px solid var(--tp-accent);
      border-radius: var(--tp-radius-lg);
      box-shadow: var(--tp-shadow);
    }

    .auth-header {
      margin-bottom: 1.5rem;
    }

    .auth-title {
      margin: 0;
      font-family: var(--tp-font-display);
      font-size: 1.125rem;
      font-weight: 400;
      line-height: 1.5;
      letter-spacing: 0;
    }

    .auth-title:focus-visible {
      outline: 2px solid var(--tp-focus);
      outline-offset: 4px;
      border-radius: var(--tp-radius-sm);
    }

    .auth-subtitle {
      margin: 0.625rem 0 0;
      font-size: 0.875rem;
      line-height: 1.55;
      color: var(--tp-text-muted);
    }

    .auth-aside {
      display: none;
    }

    @media (min-width: 40rem) {
      .auth-card {
        margin-block: auto;
        padding: 2rem;
      }
    }

    @media (min-width: 60rem) {
      .auth-page {
        grid-template-columns: minmax(0, 1fr) minmax(0, 1.15fr);
      }

      .auth-main {
        padding: 2rem 3rem;
      }

      .auth-brand {
        max-width: none;
      }

      /* The hero carries the full brand, so the form column keeps only the mark. */
      .auth-brand-text {
        display: none;
      }

      .auth-logo {
        width: 2rem;
        height: 2rem;
      }

      .auth-card {
        max-width: 24rem;
        margin: auto;
      }

      .auth-title {
        font-size: 1.375rem;
      }

      .auth-aside {
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 3rem clamp(2rem, 5vw, 5rem);
        color: #eef2f5;
        background-color: var(--swag-primary);
        /* Faint pixel grid, like a terminal's character cells. */
        background-image:
          linear-gradient(rgba(255, 255, 255, 0.035) 1px, transparent 1px),
          linear-gradient(90deg, rgba(255, 255, 255, 0.035) 1px, transparent 1px);
        background-size: 1.5rem 1.5rem;
        position: relative;
      }

      /* The six brand colours down the seam between form and hero; the
         hairline frame keeps the ink and jet segments visible. */
      .auth-aside::before {
        content: '';
        position: absolute;
        inset: 0 auto 0 0;
        width: 8px;
        background: var(--swag-stripe-vertical);
        box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.22);
      }

      /* Wide (registration): the form column takes most of the width, the
         hero shrinks to the top of a narrower panel, and the logo floats in
         the corner so it does not push the form down. */
      :host(.is-wide) .auth-page {
        grid-template-columns: minmax(0, 1.75fr) minmax(0, 1fr);
      }

      :host(.is-wide) .auth-main {
        position: relative;
        justify-content: center;
        padding: 1.25rem 2.5rem;
      }

      :host(.is-wide) .auth-brand {
        position: absolute;
        top: 1.25rem;
        left: 1.5rem;
        width: auto;
      }

      :host(.is-wide) .auth-card {
        max-width: 32rem;
        margin: 0 auto;
        padding: 1.25rem 2rem 1.5rem;
      }

      :host(.is-wide) .auth-header {
        margin-bottom: 1rem;
      }

      :host(.is-wide) .auth-title {
        font-size: 1.125rem;
      }

      :host(.is-wide) .auth-subtitle {
        margin-top: 0.375rem;
        font-size: 0.8125rem;
      }

      :host(.is-wide) .auth-aside {
        align-items: flex-start;
        padding: 2.5rem 2rem 2rem 2.75rem;
      }
    }
  `]
})
export class AuthShellComponent {
  readonly heading = input.required<string>();
  readonly subtitle = input('');
  /** Wide form column with a compact hero, for long forms such as registration. */
  readonly wide = input(false);

  private readonly headingEl = viewChild.required<ElementRef<HTMLElement>>('headingEl');

  /** Moves focus to the page heading after the card's content is replaced. */
  focusHeading(): void {
    this.headingEl().nativeElement.focus();
  }
}
