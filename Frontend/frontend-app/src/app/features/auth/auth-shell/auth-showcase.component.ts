import { Component, input } from '@angular/core';

/**
 * S.W.A.G hero shown on the right of the sign-in and registration forms on
 * wide screens. It introduces the product in words only: no figures, prices
 * or charts, since none of them would be real. It always sits on the brand's
 * deep blue-grey, whatever the theme, so its colours are fixed here.
 * `compact` scales everything down for the narrower panel beside a long form.
 */
@Component({
  selector: 'app-auth-showcase',
  host: {
    '[class.is-compact]': 'compact()'
  },
  template: `
    <p class="eyebrow">Trading terminal</p>

    <p class="word swag-wordmark">S<span class="swag-dot">.</span>W<span class="swag-dot">.</span>A<span class="swag-dot">.</span>G</p>

    <p class="tagline">
      <span class="initial">S</span>tocks <span class="initial">W</span>ealth <span class="initial">A</span>ssets and
      <span class="initial">G</span>rowth<span class="cursor" aria-hidden="true"></span>
    </p>

    <p class="headline">Every order, position and balance in one focused workspace.</p>
    <p class="lede">
      Place trades, follow each order through to its fill and keep your portfolio in view without
      leaving the screen.
    </p>

    <ul class="features">
      <li style="--icon: var(--tp-icon-wallet)">Cash balance and open positions at a glance</li>
      <li style="--icon: var(--tp-icon-receipt)">Order placement with a full, filterable history</li>
      <li style="--icon: var(--tp-icon-lock)">Verified accounts and short-lived, rotating sessions</li>
    </ul>
  `,
  styles: [`
    :host {
      display: block;
      width: 100%;
      max-width: 34rem;
      color: #eef2f5;
    }

    .eyebrow {
      display: inline-flex;
      align-items: center;
      gap: 0.5rem;
      margin: 0;
      padding: 0.25rem 0.625rem;
      font-size: 0.6875rem;
      font-weight: 700;
      letter-spacing: 0.14em;
      text-transform: uppercase;
      color: var(--swag-sunlit-clay);
      border: 1px solid color-mix(in srgb, var(--swag-sunlit-clay) 55%, transparent);
      border-radius: 2px;
    }

    .eyebrow::before {
      content: '';
      width: 0.4375rem;
      height: 0.4375rem;
      background-color: var(--swag-sunlit-clay);
    }

    .word {
      margin: 1.75rem 0 0;
      font-size: clamp(2.25rem, 4.6vw, 4.25rem);
      line-height: 1;
      letter-spacing: 0;
      color: #ffffff;
      text-shadow: 4px 4px 0 var(--swag-ink-black);
    }

    .tagline {
      margin: 1.25rem 0 0;
      font-size: clamp(0.9375rem, 1.35vw, 1.125rem);
      font-weight: 600;
      letter-spacing: 0.04em;
      color: #c8d4de;
    }

    .initial {
      font-weight: 800;
      color: var(--swag-accent-bright);
    }

    .cursor {
      display: inline-block;
      width: 0.55em;
      height: 1.05em;
      margin-left: 0.25em;
      vertical-align: -0.15em;
      background-color: var(--swag-accent);
      animation: swag-blink 1.1s steps(1) infinite;
    }

    @keyframes swag-blink {
      50% {
        opacity: 0;
      }
    }

    @media (prefers-reduced-motion: reduce) {
      .cursor {
        animation: none;
      }
    }

    .headline {
      margin: 2.5rem 0 0;
      padding-top: 1.75rem;
      font-size: clamp(1.125rem, 1.6vw, 1.375rem);
      font-weight: 700;
      line-height: 1.35;
      color: #ffffff;
    }

    /* The six brand colours as a divider under the wordmark. The hairline
       frame keeps the ink and jet segments visible on the jet background. */
    .headline::before {
      content: '';
      display: block;
      height: 8px;
      margin: -1.75rem 0 1.75rem;
      background: var(--swag-stripe);
      box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.22);
    }

    .lede {
      margin: 0.875rem 0 0;
      font-size: 0.875rem;
      line-height: 1.65;
      color: #a9bac8;
    }

    .features {
      display: grid;
      gap: 0.625rem;
      margin: 1.75rem 0 0;
      padding: 0;
      list-style: none;
      font-size: 0.8125rem;
    }

    .features li {
      display: flex;
      align-items: center;
      gap: 0.75rem;
      padding: 0.625rem 0.75rem;
      color: #e3e9ee;
      background-color: rgba(5, 9, 30, 0.5);
      border: 1px solid #2c4356;
      border-left: 3px solid var(--swag-accent);
      border-radius: 2px;
    }

    .features li::before {
      content: '';
      flex: none;
      width: 1.125rem;
      height: 1.125rem;
      background-color: var(--swag-sunlit-clay);
      -webkit-mask: var(--icon) center / contain no-repeat;
      mask: var(--icon) center / contain no-repeat;
    }

    /* Compact: same content, smaller, for the narrow panel beside registration. */
    :host(.is-compact) .eyebrow {
      font-size: 0.625rem;
    }

    :host(.is-compact) .word {
      margin-top: 1.25rem;
      font-size: clamp(1.75rem, 2.9vw, 2.75rem);
      text-shadow: 3px 3px 0 var(--swag-ink-black);
    }

    :host(.is-compact) .tagline {
      margin-top: 0.875rem;
      font-size: 0.8125rem;
    }

    :host(.is-compact) .headline {
      margin-top: 1.75rem;
      padding-top: 1.25rem;
      font-size: 0.9375rem;
    }

    :host(.is-compact) .headline::before {
      height: 6px;
      margin: -1.25rem 0 1.25rem;
    }

    :host(.is-compact) .lede {
      margin-top: 0.625rem;
      font-size: 0.75rem;
      line-height: 1.6;
    }

    :host(.is-compact) .features {
      gap: 0.5rem;
      margin-top: 1.25rem;
      font-size: 0.75rem;
    }

    :host(.is-compact) .features li {
      padding: 0.5rem 0.625rem;
    }

    :host(.is-compact) .features li::before {
      width: 1rem;
      height: 1rem;
    }
  `]
})
export class AuthShowcaseComponent {
  /** Smaller type and spacing, for the narrow hero beside a long form. */
  readonly compact = input(false);
}
