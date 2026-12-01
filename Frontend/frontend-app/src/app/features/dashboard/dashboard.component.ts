import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { CurrencyPipe, DatePipe, DecimalPipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { forkJoin } from 'rxjs';
import { MockAuthService } from '../../shared/services/auth.service';
import { MockKycService } from '../../shared/services/kyc.service';
import { TradeApiService } from '../../shared/services/trade-api.service';
import { ErrorMappingService } from '../../shared/services/error-mapping.service';
import { StatusBadgeComponent } from '../../shared/ui/status-badge.component';
import { PnlValueComponent } from '../../shared/ui/pnl-value.component';
import { AccountStatusNoticeComponent } from '../../shared/ui/account-status-notice.component';
import { Account, Holding, Position, TradeApiError } from '../../shared/models/order.models';

interface PortfolioSummary {
  cash: number;
  holdings: number;
  total: number;
  unrealizedPnl: number;
  unrealizedPnlPercent: number | null;
  currency: string;
  asOf: string;
}

@Component({
  selector: 'app-dashboard',
  imports: [RouterLink, CurrencyPipe, DatePipe, DecimalPipe, StatusBadgeComponent, PnlValueComponent, AccountStatusNoticeComponent],
  template: `
    <div class="tp-page">
      <header class="tp-page-header">
        <div>
          <h1 data-testid="dashboard-welcome">Welcome back, {{ user()?.username }}</h1>
          <p>Your cash, holdings and account at a glance.</p>
        </div>
        <div class="tp-actions">
          <a class="tp-btn tp-btn-secondary" routerLink="/portfolio" data-testid="dashboard-view-portfolio">Portfolio</a>
          <a class="tp-btn tp-btn-secondary" routerLink="/orders/history">Order history</a>
          <a class="tp-btn tp-btn-primary tp-btn-icon-plus" data-icon routerLink="/orders/new">Place order</a>
        </div>
      </header>

      <app-account-status-notice [status]="account()?.status" />

      @if (errorMessage(); as message) {
        <div class="tp-alert tp-alert-error" role="alert" data-testid="dashboard-error"><span>{{ message }}</span></div>
      }

      <section class="tp-panel tp-stat-primary" aria-labelledby="account-heading" [attr.aria-busy]="isLoading()">
        <div class="tp-panel-header">
          <h2 id="account-heading">Account</h2>
        </div>
        <dl class="account-grid tp-panel-body">
          <div>
            <dt>Available cash</dt>
            <dd class="account-cash" data-testid="dashboard-cash">{{ (summary()?.cash | currency: currency()) ?? '—' }}</dd>
            <dd class="account-meta">
              @if (summary()?.asOf; as asOf) {
                As of {{ asOf | date: 'MMM d, h:mm a' }}
              } @else {
                Ready to invest
              }
            </dd>
          </div>
          <div>
            <dt>Holder</dt>
            <dd>{{ account()?.holderName ?? '—' }}</dd>
          </div>
          <div>
            <dt>Status</dt>
            <dd>
              @if (account(); as acc) {
                <app-status-badge data-testid="dashboard-account-status" [status]="acc.status" />
              } @else {
                —
              }
            </dd>
          </div>
          <div>
            <dt>Verification</dt>
            <dd><app-status-badge data-testid="dashboard-kyc-status" [status]="kycStatus()" /></dd>
          </div>
        </dl>
      </section>

      <div class="tp-grid tp-grid-2">
        <section class="tp-panel" aria-labelledby="allocation-heading">
          <div class="tp-panel-header">
            <div>
              <h2 id="allocation-heading">Holdings allocation</h2>
              <p>Share of settled holdings value by stock</p>
            </div>
          </div>
          <div class="tp-panel-body">
            @if (isLoading()) {
              <p class="tp-empty">Loading holdings…</p>
            } @else if (allocation().length === 0) {
              <div class="tp-empty">
                <strong>No settled holdings</strong>
                Your allocation appears once a position settles.
              </div>
            } @else {
              <div class="allocation" data-testid="holdings-pie">
                <svg class="donut" viewBox="0 0 42 42" role="img" aria-labelledby="allocation-heading">
                  @for (slice of allocation(); track slice.symbol) {
                    <circle
                      class="donut-slice"
                      cx="21" cy="21" r="15.9155"
                      [style.stroke]="slice.color"
                      [attr.stroke-dasharray]="slice.dashArray"
                      [attr.stroke-dashoffset]="slice.dashOffset"
                      [class.dimmed]="activeSymbol() && activeSymbol() !== slice.symbol"
                      (mouseenter)="activeSymbol.set(slice.symbol)"
                      (mouseleave)="activeSymbol.set(null)">
                      <title>{{ slice.symbol }}: {{ slice.value | currency: currency() }} ({{ slice.percent | number: '1.1-1' }}%)</title>
                    </circle>
                  }
                  <text x="21" y="20.5" class="donut-total">{{ holdingsTotal()?.value | currency: currency() : 'symbol' : '1.0-0' }}</text>
                  <text x="21" y="25" class="donut-caption">{{ allocation().length }} {{ allocation().length === 1 ? 'stock' : 'stocks' }}</text>
                </svg>
                <ul class="legend">
                  @for (slice of allocation(); track slice.symbol) {
                    <li
                      data-testid="holdings-pie-legend-item"
                      [attr.data-symbol]="slice.symbol"
                      [class.active]="activeSymbol() === slice.symbol"
                      (mouseenter)="activeSymbol.set(slice.symbol)"
                      (mouseleave)="activeSymbol.set(null)">
                      <span class="swatch" [style.background]="slice.color" aria-hidden="true"></span>
                      <span class="legend-symbol">{{ slice.symbol }}</span>
                      <span class="legend-value">{{ slice.value | currency: currency() }}</span>
                      <span class="legend-percent">{{ slice.percent | number: '1.1-1' }}%</span>
                    </li>
                  }
                </ul>
              </div>
            }
          </div>
        </section>

        <section class="tp-panel" aria-labelledby="summary-heading" [attr.aria-busy]="isLoading()">
          <div class="tp-panel-header">
            <div>
              <h2 id="summary-heading">Summary</h2>
              <p>Holdings and positions at live price</p>
            </div>
          </div>
          <dl class="tp-details tp-panel-body">
            <div><dt>Total portfolio</dt><dd data-testid="dashboard-total">{{ (summary()?.total | currency: currency()) ?? '—' }}</dd></div>
            <div><dt>Holdings value</dt><dd data-testid="dashboard-holdings-value">{{ (summary()?.holdings | currency: currency()) ?? '—' }}</dd></div>
            <div>
              <dt>Unrealized P&amp;L</dt>
              <dd data-testid="dashboard-unrealized-pnl"><app-pnl-value [value]="summary()?.unrealizedPnl" [currency]="currency()" /></dd>
            </div>
            <div>
              <dt>Unrealized P&amp;L %</dt>
              <dd data-testid="dashboard-unrealized-pnl-percent"><app-pnl-value kind="percent" [value]="summary()?.unrealizedPnlPercent" /></dd>
            </div>
            <div><dt>Open positions</dt><dd data-testid="dashboard-position-count">{{ positions().length }}</dd></div>
            <div><dt>Settled holdings</dt><dd data-testid="dashboard-holding-count">{{ holdings().length }}</dd></div>
          </dl>
        </section>
      </div>

      <section class="tp-panel" aria-labelledby="positions-heading">
        <div class="tp-panel-header">
          <div>
            <h2 id="positions-heading">Positions</h2>
          </div>
          <div class="tp-actions">
            <a class="tp-btn tp-btn-secondary" routerLink="/positions">All positions</a>
          </div>
        </div>
        @if (isLoading()) {
          <p class="tp-empty">Loading positions…</p>
        } @else if (positions().length === 0) {
          <div class="tp-empty">
            <strong>No open positions</strong>
            Filled buy orders will appear here.
          </div>
        } @else {
          <div class="tp-table-wrap" tabindex="0" role="region" aria-label="Positions table">
            <table class="tp-table">
              <thead>
                <tr>
                  <th scope="col">Symbol</th>
                  <th scope="col" class="num">Quantity</th>
                  <th scope="col" class="num">Avg cost</th>
                  <th scope="col" class="num">Live price</th>
                  <th scope="col" class="num">Market value</th>
                  <th scope="col" class="num">Unrealized P&amp;L</th>
                  <th scope="col" class="num">P&amp;L %</th>
                </tr>
              </thead>
              <tbody>
                @for (position of positions(); track position.symbol) {
                  <tr data-testid="position-row" [attr.data-symbol]="position.symbol">
                    <td><strong>{{ position.symbol }}</strong></td>
                    <td class="num">{{ position.quantity | number }}</td>
                    <td class="num">{{ position.averageCost | currency: currency() }}</td>
                    <td class="num">{{ (position.currentPrice ?? position.averageCost) | currency: currency() }}</td>
                    <td class="num">{{ (position.marketValue ?? position.quantity * position.averageCost) | currency: currency() }}</td>
                    <!-- "—" until market-data has sent a quote for this symbol -->
                    <td class="num" data-testid="position-unrealized-pnl">
                      <app-pnl-value [value]="position.unrealizedPnl" [currency]="currency()" />
                    </td>
                    <td class="num" data-testid="position-unrealized-pnl-percent">
                      <app-pnl-value kind="percent" [value]="position.unrealizedPnlPercent" />
                    </td>
                  </tr>
                }
              </tbody>
              <tfoot>
                <tr data-testid="positions-total-row">
                  <th scope="row" colspan="4">Total</th>
                  <td class="num">{{ summary()?.holdings | currency: currency() }}</td>
                  <td class="num" data-testid="positions-total-pnl">
                    <app-pnl-value [value]="summary()?.unrealizedPnl" [currency]="currency()" />
                  </td>
                  <td class="num" data-testid="positions-total-pnl-percent">
                    <app-pnl-value kind="percent" [value]="summary()?.unrealizedPnlPercent" />
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        }
      </section>

      <section class="tp-panel" aria-labelledby="holdings-heading">
        <div class="tp-panel-header">
          <div>
            <h2 id="holdings-heading">Holdings</h2>
          </div>
          <div class="tp-actions">
            <a class="tp-btn tp-btn-secondary" routerLink="/holdings">All holdings</a>
          </div>
        </div>
        @if (isLoading()) {
          <p class="tp-empty">Loading holdings…</p>
        } @else if (holdings().length === 0) {
          <div class="tp-empty">
            <strong>No settled holdings</strong>
            Positions move here about 15 seconds after their fill settles.
          </div>
        } @else {
          <div class="tp-table-wrap" tabindex="0" role="region" aria-label="Holdings table">
            <table class="tp-table">
              <thead>
                <tr>
                  <th scope="col">Symbol</th>
                  <th scope="col" class="num">Quantity</th>
                  <th scope="col" class="num">Avg cost</th>
                  <th scope="col" class="num">Live price</th>
                  <th scope="col" class="num">Market value</th>
                  <th scope="col" class="num">Unrealized P&amp;L</th>
                  <th scope="col" class="num">P&amp;L %</th>
                </tr>
              </thead>
              <tbody>
                @for (holding of holdings(); track holding.symbol) {
                  <tr data-testid="holding-row" [attr.data-symbol]="holding.symbol">
                    <td><strong>{{ holding.symbol }}</strong></td>
                    <td class="num">{{ holding.quantity | number }}</td>
                    <td class="num">{{ holding.averageCost | currency: currency() }}</td>
                    <td class="num">{{ (holding.currentPrice ?? holding.averageCost) | currency: currency() }}</td>
                    <td class="num">{{ (holding.marketValue ?? holding.quantity * holding.averageCost) | currency: currency() }}</td>
                    <td class="num" data-testid="holding-unrealized-pnl">
                      <app-pnl-value [value]="holding.unrealizedPnl" [currency]="currency()" />
                    </td>
                    <td class="num" data-testid="holding-unrealized-pnl-percent">
                      <app-pnl-value kind="percent" [value]="holding.unrealizedPnlPercent" />
                    </td>
                  </tr>
                }
              </tbody>
              <tfoot>
                <tr data-testid="holdings-total-row">
                  <th scope="row" colspan="4">Total</th>
                  <td class="num">{{ holdingsTotal()?.value | currency: currency() }}</td>
                  <td class="num" data-testid="holdings-total-pnl">
                    <app-pnl-value [value]="holdingsTotal()?.pnl" [currency]="currency()" />
                  </td>
                  <td class="num" data-testid="holdings-total-pnl-percent">
                    <app-pnl-value kind="percent" [value]="holdingsTotal()?.pnlPercent" />
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        }
      </section>
    </div>
  `,
  styles: [`
    tfoot th,
    tfoot td {
      padding: 0.75rem 1.25rem;
      font-weight: 600;
      white-space: nowrap;
      border-top: 1px solid var(--tp-border);
    }
    tfoot th { text-align: left; color: var(--tp-text); }

    .account-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 1.25rem 1.5rem;
      margin: 0;
    }
    @media (min-width: 48rem) {
      .account-grid { grid-template-columns: repeat(4, minmax(0, 1fr)); }
      .account-grid > div + div {
        padding-left: 1.5rem;
        border-left: 1px solid var(--tp-border);
      }
    }
    .account-grid dt {
      font-size: 0.6875rem;
      font-weight: 700;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: var(--tp-text-muted);
    }
    .account-grid dd {
      margin: 0.375rem 0 0;
      font-weight: 500;
      overflow-wrap: anywhere;
    }
    .account-grid .account-cash {
      font-size: 1.5rem;
      font-weight: 700;
      line-height: 1.15;
      letter-spacing: -0.02em;
      color: var(--tp-text);
      font-variant-numeric: tabular-nums;
    }
    .account-grid .account-meta {
      font-size: 0.8125rem;
      font-weight: 400;
      color: var(--tp-text-muted);
    }

    /* Categorical slots, fixed order; dark steps chosen for the dark surface. */
    :host {
      --slice-1: #2a78d6; --slice-2: #eb6834; --slice-3: #1baf7a; --slice-4: #eda100;
      --slice-5: #e87ba4; --slice-6: #008300; --slice-7: #4a3aa7; --slice-other: #8a958f;
    }
    @media (prefers-color-scheme: dark) {
      :host-context(html:not([data-theme='light'])) {
        --slice-1: #3987e5; --slice-2: #d95926; --slice-3: #199e70; --slice-4: #c98500;
        --slice-5: #d55181; --slice-6: #008300; --slice-7: #9085e9; --slice-other: #6f7d76;
      }
    }
    :host-context(html[data-theme='dark']) {
      --slice-1: #3987e5; --slice-2: #d95926; --slice-3: #199e70; --slice-4: #c98500;
      --slice-5: #d55181; --slice-6: #008300; --slice-7: #9085e9; --slice-other: #6f7d76;
    }

    .allocation {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 1.5rem;
    }
    .donut { flex: none; width: 11rem; height: 11rem; }
    .donut-slice {
      fill: none;
      stroke-width: 6;
      transition: opacity 120ms ease;
      cursor: default;
    }
    .donut-slice.dimmed { opacity: 0.35; }
    .donut-total {
      text-anchor: middle;
      font-size: 4.25px;
      font-weight: 600;
      fill: var(--tp-text);
      font-variant-numeric: tabular-nums;
    }
    .donut-caption {
      text-anchor: middle;
      font-size: 2.75px;
      fill: var(--tp-text-muted);
    }
    .legend {
      flex: 1 1 12rem;
      display: grid;
      gap: 0.25rem;
      margin: 0;
      padding: 0;
      list-style: none;
      font-size: 0.875rem;
    }
    .legend li {
      display: grid;
      grid-template-columns: auto 1fr auto auto;
      align-items: center;
      gap: 0.625rem;
      padding: 0.3125rem 0.5rem;
      border-radius: var(--tp-radius);
    }
    .legend li.active { background: var(--tp-surface-raised); }
    .swatch { width: 0.625rem; height: 0.625rem; border-radius: 2px; }
    .legend-symbol { font-weight: 600; }
    .legend-value { font-variant-numeric: tabular-nums; }
    .legend-percent {
      min-width: 3.5rem;
      text-align: right;
      color: var(--tp-text-muted);
      font-variant-numeric: tabular-nums;
    }
  `]
})
export class DashboardComponent implements OnInit {
  private readonly authService = inject(MockAuthService);
  private readonly kycService = inject(MockKycService);
  private readonly tradeApi = inject(TradeApiService);
  private readonly errorMapping = inject(ErrorMappingService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly user = this.authService.currentUser$;
  protected readonly kycStatus = signal('NOT_SUBMITTED');
  protected readonly account = signal<Account | null>(null);
  protected readonly positions = signal<Position[]>([]);
  protected readonly holdings = signal<Holding[]>([]);
  protected readonly summary = signal<PortfolioSummary | null>(null);
  protected readonly holdingsTotal = signal<{ value: number; pnl: number; pnlPercent: number | null } | null>(null);
  protected readonly currency = computed(() => this.summary()?.currency || 'USD');
  protected readonly activeSymbol = signal<string | null>(null);
  protected readonly allocation = computed(() => buildAllocation(this.holdings()));
  protected readonly isLoading = signal(false);
  protected readonly errorMessage = signal('');

  ngOnInit(): void {
    this.kycStatus.set(this.kycService.getCurrentUserKycStatus() ?? 'NOT_SUBMITTED');
    this.loadAccountSummary();
  }

  private loadAccountSummary(): void {
    this.isLoading.set(true);
    this.errorMessage.set('');

    forkJoin({
      account: this.tradeApi.getAccount(),
      balance: this.tradeApi.getBalance(),
      positions: this.tradeApi.getPositions(),
      holdings: this.tradeApi.getHoldings()
    })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({ account, balance, positions, holdings }) => {
          // Positions carry the latest market-data price when the backend has
          // seen a quote; otherwise fall back to average cost. Holdings use
          // the same maths: both count towards portfolio value and P&L.
          const positionsValue = positions.reduce(
            (total, position) =>
              total + (position.marketValue ?? position.quantity * position.averageCost),
            0
          );
          const holdingsValue = holdings.reduce(
            (total, holding) =>
              total + (holding.marketValue ?? holding.quantity * holding.averageCost),
            0
          );

          // A row without a live quote is valued at cost, so it adds
          // nothing to P&L but still counts towards the cost basis.
          const costBasis =
            positions.reduce((total, position) => total + position.quantity * position.averageCost, 0) +
            holdings.reduce((total, holding) => total + holding.quantity * holding.averageCost, 0);
          const unrealizedPnl = roundToCents(
            positions.reduce((total, position) => total + (position.unrealizedPnl ?? 0), 0) +
            holdings.reduce((total, holding) => total + (holding.unrealizedPnl ?? 0), 0)
          );
          const holdingsCost = holdings.reduce(
            (total, holding) => total + holding.quantity * holding.averageCost, 0);
          const holdingsPnl = roundToCents(
            holdings.reduce((total, holding) => total + (holding.unrealizedPnl ?? 0), 0));

          this.account.set(account);
          this.positions.set(positions);
          this.holdings.set(holdings);
          this.holdingsTotal.set({
            value: holdingsValue,
            pnl: holdingsPnl,
            pnlPercent: holdingsCost > 0 ? roundToCents((holdingsPnl / holdingsCost) * 100) : null
          });
          this.summary.set({
            cash: balance.cashBalance,
            holdings: positionsValue + holdingsValue,
            total: balance.cashBalance + positionsValue + holdingsValue,
            unrealizedPnl,
            unrealizedPnlPercent: costBasis > 0 ? roundToCents((unrealizedPnl / costBasis) * 100) : null,
            currency: balance.currency,
            asOf: balance.asOf
          });
          this.isLoading.set(false);
        },
        error: (err: TradeApiError) => {
          this.isLoading.set(false);
          this.errorMessage.set(
            this.errorMapping.isNetworkError(err.status)
              ? this.errorMapping.getNetworkErrorMessage()
              : this.errorMapping.getErrorMessage(err.errorCode)
          );
        }
      });
  }
}

interface AllocationSlice {
  symbol: string;
  value: number;
  percent: number;
  color: string;
  dashArray: string;
  dashOffset: number;
}

// Seven named slots; anything beyond folds into "Other" rather than a generated hue.
const SLICE_COLORS = Array.from({ length: 7 }, (_, i) => `var(--slice-${i + 1})`);
const SLICE_GAP = 0.6;

// Donut segments on a circle of circumference 100, so dash lengths are percentages.
function buildAllocation(holdings: Holding[]): AllocationSlice[] {
  const rows = holdings
    .map((holding) => ({
      symbol: holding.symbol,
      value: holding.marketValue ?? holding.quantity * holding.averageCost
    }))
    .filter((row) => row.value > 0)
    .sort((a, b) => b.value - a.value);
  const total = rows.reduce((sum, row) => sum + row.value, 0);
  if (total <= 0) {
    return [];
  }

  const named = rows.length > SLICE_COLORS.length ? rows.slice(0, SLICE_COLORS.length - 1) : rows;
  const slices = named.map((row, i) => ({ ...row, color: SLICE_COLORS[i] }));
  if (named.length < rows.length) {
    const otherValue = rows.slice(named.length).reduce((sum, row) => sum + row.value, 0);
    slices.push({ symbol: 'Other', value: otherValue, color: 'var(--slice-other)' });
  }

  const gap = slices.length > 1 ? SLICE_GAP : 0;
  let start = 0;
  return slices.map((slice) => {
    const percent = (slice.value / total) * 100;
    const length = Math.max(percent - gap, 0.01);
    const result: AllocationSlice = {
      ...slice,
      percent,
      dashArray: `${length} ${100 - length}`,
      // Start at 12 o'clock and run clockwise.
      dashOffset: 25 - start
    };
    start += percent;
    return result;
  });
}

function roundToCents(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}
