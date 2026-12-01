import { Component, DestroyRef, OnInit, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { EMPTY, Subject, catchError, debounceTime, distinctUntilChanged, map, merge, startWith, switchMap } from 'rxjs';
import { TradeApiService } from '../../shared/services/trade-api.service';
import { PortfolioApiService } from '../../shared/services/portfolio-api.service';
import { ErrorMappingService } from '../../shared/services/error-mapping.service';
import { Advice, AdvisorAction } from '../../shared/models/portfolio.models';
import { TradeApiError } from '../../shared/models/order.models';

/**
 * The portfolio advisor (docs/sprint/portfolio-advisor.md): what to do with
 * each holding over the next three months, and why.
 *
 * GET /api/v1/portfolio/{accountId}/advice on the trade API runs the Python
 * advisor (Services/advisor-service) on the account's holdings and returns
 * the advice as text; every calculation happens there, and this screen only
 * displays it. Changing the target return asks again, and so does Refresh
 * advice, which re-reads the current holdings (e.g. after a trade fills).
 *
 * Each part is a collapsible section showing only its heading until opened:
 * the overview, and one per holding, whose heading already carries the
 * action and instruction. What is open stays open across refreshes.
 */
@Component({
  selector: 'app-advisor',
  imports: [RouterLink],
  template: `
    <div class="tp-page">
      <header class="tp-page-header">
        <div>
          <h1>Advisor</h1>
          <p>What to do with what you hold over the next three months, and why.</p>
        </div>
        <div class="tp-actions">
          <button
            type="button"
            class="tp-btn tp-btn-secondary"
            (click)="refresh()"
            [disabled]="isLoading()"
            data-testid="advisor-refresh"
          >
            {{ isLoading() ? 'Refreshing…' : 'Refresh advice' }}
          </button>
          <a class="tp-btn tp-btn-secondary" routerLink="/portfolio">Portfolio</a>
          <a class="tp-btn tp-btn-primary tp-btn-icon-plus" data-icon routerLink="/orders/new">Place order</a>
        </div>
      </header>

      <div class="tp-alert tp-alert-info" role="note" data-testid="advisor-disclaimer">
        <span>
          <strong>Model estimates, not financial advice.</strong>
          No model can guarantee a profit, and every chance shown is the model's, not the market's.
        </span>
      </div>

      @if (errorMessage(); as message) {
        <div class="tp-alert tp-alert-error" role="alert" data-testid="advisor-error"><span>{{ message }}</span></div>
      }

      @if (advice(); as a) {
        <div class="toolbar" [attr.aria-busy]="isLoading()">
          <form class="target" (submit)="$event.preventDefault()">
              <label class="tp-label" for="target">Minimum 3-month return</label>
              <input
                class="tp-input"
                id="target"
                type="number"
                min="1"
                max="30"
                step="1"
                [value]="targetPct()"
                (input)="setTarget($event)"
                data-testid="advisor-target"
              />
              <span class="tp-muted">%</span>
          </form>
          @if (updatedAt(); as at) {
            <span class="tp-muted updated" data-testid="advisor-updated">Based on your holdings at {{ at.toLocaleTimeString() }}</span>
          }
          <button type="button" class="tp-btn tp-btn-secondary toggle-all" (click)="toggleAll(a)" data-testid="advisor-toggle-all">
            {{ allOpen(a) ? 'Collapse all' : 'Expand all' }}
          </button>
        </div>

        <details class="tp-panel section" [open]="isOpen('overview')" (toggle)="onToggle('overview', $event)" data-testid="advisor-overview">
          <summary><h2>The advice</h2><span class="hint tp-muted">Overview of your portfolio</span></summary>
          <ul class="summary" data-testid="advisor-summary">
            @for (line of a.summary; track $index) {
              <li>{{ line }}</li>
            }
          </ul>
        </details>

        @if (a.holdings.length > 0) {
          <h2 class="group-heading">What to do with each holding</h2>
          @for (h of a.holdings; track h.symbol) {
            <details
              class="tp-panel section card"
              [open]="isOpen(h.symbol)"
              (toggle)="onToggle(h.symbol, $event)"
              data-testid="advice-card"
              [attr.data-symbol]="h.symbol"
            >
              <summary>
                <strong class="symbol">{{ h.symbol }}</strong>
                <span [class]="'tp-badge ' + tone(h.action)" data-testid="advice-action">{{ h.actionLabel }}</span>
                @if (h.instruction) {
                  <span class="qty" data-testid="advice-instruction">{{ h.instruction }}</span>
                }
                <span class="hint tp-muted">Why?</span>
              </summary>
              <ul class="reasons">
                @for (reason of h.reasons; track $index) {
                  <li>{{ reason }}</li>
                }
              </ul>
            </details>
          }
        }
      } @else if (isLoading()) {
        <p class="tp-empty" role="status">Analysing your portfolio…</p>
      }
    </div>
  `,
  styles: [`
    .toolbar { display: flex; flex-wrap: wrap; align-items: center; gap: 0.75rem 1.25rem; }
    .target { display: flex; align-items: center; gap: 0.5rem; }
    .target .tp-label { margin: 0; white-space: nowrap; }
    .target .tp-input { width: 5rem; }
    .updated { font-size: 0.8125rem; }
    .toggle-all { margin-left: auto; }
    .group-heading { margin: 0.5rem 0 0; font-size: 1rem; }
    .section summary {
      display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem 0.75rem;
      padding: 0.875rem 1.25rem; cursor: pointer; list-style: none;
    }
    .section summary::-webkit-details-marker { display: none; }
    .section summary::before {
      content: ''; width: 0.5rem; height: 0.5rem; flex: none; transition: transform 0.15s;
      border-right: 2px solid var(--tp-text-muted); border-bottom: 2px solid var(--tp-text-muted); transform: rotate(-45deg);
    }
    .section[open] summary::before { transform: rotate(45deg); }
    .section summary:focus-visible { outline: 2px solid var(--tp-focus); outline-offset: -2px; }
    .section summary h2 { margin: 0; font-size: 1rem; }
    .hint { margin-left: auto; font-size: 0.8125rem; }
    .section[open] .hint { visibility: hidden; }
    .summary, .reasons { margin: 0; padding: 0 1.25rem 1rem 2.75rem; display: grid; gap: 0.5rem; line-height: 1.5; }
    .reasons { font-size: 0.875rem; gap: 0.375rem; }
    .symbol { font-size: 1.125rem; }
    .qty { font-weight: 600; font-size: 0.875rem; }
  `]
})
export class AdvisorComponent implements OnInit {
  private readonly tradeApi = inject(TradeApiService);
  private readonly portfolioApi = inject(PortfolioApiService);
  private readonly errorMapping = inject(ErrorMappingService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly targetChanges = new Subject<number>();
  private readonly refreshes = new Subject<void>();

  protected readonly advice = signal<Advice | null>(null);
  protected readonly updatedAt = signal<Date | null>(null);
  protected readonly targetPct = signal(5);
  protected readonly isLoading = signal(false);
  protected readonly errorMessage = signal('');
  /** Open sections: 'overview' and holding symbols. All start closed: only the headings show. */
  protected readonly openSections = signal<ReadonlySet<string>>(new Set());

  ngOnInit(): void {
    this.isLoading.set(true);
    this.tradeApi
      .getAccount()
      .pipe(
        switchMap((account) =>
          merge(
            this.targetChanges.pipe(debounceTime(300), startWith(this.targetPct()), distinctUntilChanged()),
            // A refresh asks again at the current target, even if it has not changed.
            this.refreshes.pipe(map(() => this.targetPct()))
          ).pipe(
            switchMap((target) => {
              this.isLoading.set(true);
              return this.portfolioApi.getAdvice(account.id, target / 100).pipe(
                // Keep listening for target changes after a failed request.
                catchError((err: TradeApiError) => {
                  this.showError(err);
                  return EMPTY;
                })
              );
            })
          )
        ),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe({
        next: (advice) => {
          this.advice.set(advice);
          this.updatedAt.set(new Date());
          this.errorMessage.set('');
          this.isLoading.set(false);
        },
        error: (err: TradeApiError) => this.showError(err)
      });
  }

  protected setTarget(event: Event): void {
    const value = Number((event.target as HTMLInputElement).value);
    if (Number.isFinite(value) && value >= 1 && value <= 30) {
      this.targetPct.set(value);
      this.targetChanges.next(value);
    }
  }

  protected refresh(): void {
    this.refreshes.next();
  }

  protected isOpen(key: string): boolean {
    return this.openSections().has(key);
  }

  /** Mirrors the browser's own open/close of a section, so it survives the advice being refreshed. */
  protected onToggle(key: string, event: Event): void {
    const open = (event.target as HTMLDetailsElement).open;
    if (open === this.isOpen(key)) {
      return;
    }
    const next = new Set(this.openSections());
    if (open) {
      next.add(key);
    } else {
      next.delete(key);
    }
    this.openSections.set(next);
  }

  protected allOpen(advice: Advice): boolean {
    return this.sectionKeys(advice).every((key) => this.isOpen(key));
  }

  protected toggleAll(advice: Advice): void {
    this.openSections.set(this.allOpen(advice) ? new Set() : new Set(this.sectionKeys(advice)));
  }

  private sectionKeys(advice: Advice): string[] {
    return ['overview', ...advice.holdings.map((h) => h.symbol)];
  }

  protected tone(action: AdvisorAction): string {
    switch (action) {
      case 'BUY_MORE':
      case 'AVERAGE_DOWN':
        return 'tp-badge-positive';
      case 'TRIM':
      case 'TAKE_PROFIT':
        return 'tp-badge-warning';
      case 'EXIT':
        return 'tp-badge-negative';
      default:
        return '';
    }
  }

  private showError(err: TradeApiError): void {
    this.isLoading.set(false);
    this.errorMessage.set(
      this.errorMapping.isNetworkError(err.status)
        ? this.errorMapping.getNetworkErrorMessage()
        : this.errorMapping.getErrorMessage(err.errorCode)
    );
  }
}
