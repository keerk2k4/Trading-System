import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { CurrencyPipe, DatePipe } from '@angular/common';
import {
  AbstractControl,
  NonNullableFormBuilder,
  ReactiveFormsModule,
  ValidationErrors,
  Validators
} from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { TradeApiService } from '../../shared/services/trade-api.service';
import { ErrorMappingService } from '../../shared/services/error-mapping.service';
import { StatusBadgeComponent } from '../../shared/ui/status-badge.component';
import { SymbolSearchResultsComponent } from '../../shared/ui/symbol-search-results.component';
import { WatchlistService } from '../../shared/services/watchlist.service';
import { WatchlistStock } from '../../shared/models/watchlist.models';
import { PriceAlert, PriceAlertDirection, TradeApiError } from '../../shared/models/order.models';

function positive(control: AbstractControl<number | null>): ValidationErrors | null {
  const value = control.value;
  return value === null || value > 0 ? null : { positive: true };
}

function twoDecimals(control: AbstractControl<number | null>): ValidationErrors | null {
  const value = control.value;
  if (value === null) {
    return null;
  }
  return Math.abs(value * 100 - Math.round(value * 100)) < 1e-6 ? null : { twoDecimals: true };
}

/**
 * Price alerts: the customer sets a target price and a direction, and the
 * backend sends a notification (in app, plus email when that is the chosen
 * channel in Settings) the first time the last traded price reaches it.
 * Alerts fire once; ACTIVE ones can be cancelled here.
 */
@Component({
  selector: 'app-price-alerts',
  imports: [ReactiveFormsModule, RouterLink, CurrencyPipe, DatePipe, StatusBadgeComponent, SymbolSearchResultsComponent],
  template: `
    <div class="tp-page">
      <header class="tp-page-header">
        <div>
          <h1>Price alerts</h1>
          <p>Get notified the first time a stock's price reaches your target.</p>
        </div>
        <div class="tp-actions">
          <button
            class="tp-btn tp-btn-secondary"
            type="button"
            data-testid="alerts-refresh"
            [attr.aria-disabled]="isLoading() ? 'true' : null"
            (click)="refresh()"
          >
            {{ isLoading() ? 'Refreshing…' : 'Refresh' }}
          </button>
          <a class="tp-btn tp-btn-secondary" routerLink="/watchlist">Watchlist</a>
          <a class="tp-btn tp-btn-secondary" routerLink="/settings" data-testid="alerts-to-settings">Alert channel</a>
        </div>
      </header>

      <div class="tp-grid tp-grid-main-side">
        <section class="tp-panel" aria-labelledby="alert-list-heading" [attr.aria-busy]="isLoading()">
          <div class="tp-panel-header">
            <div>
              <h2 id="alert-list-heading">My alerts</h2>
              <p class="tp-num" role="status" data-testid="alerts-count">
                {{ isLoading() ? 'Loading alerts…' : activeCount() + ' active of ' + alerts().length }}
              </p>
            </div>
          </div>

          @if (listError(); as message) {
            <div class="tp-panel-body">
              <div class="tp-alert tp-alert-error" role="alert" data-testid="alerts-error"><span>{{ message }}</span></div>
            </div>
          }

          @if (alerts().length === 0) {
            @if (!isLoading() && !listError()) {
              <div class="tp-empty" data-testid="alerts-empty">
                <strong>No price alerts yet</strong>
                Use the form to set your first target, or pick a stock from your
                <a class="tp-link" routerLink="/watchlist">watchlist</a>.
              </div>
            }
          } @else {
            <div class="tp-table-wrap" tabindex="0" role="region" aria-label="Price alerts table">
              <table class="tp-table">
                <thead>
                  <tr>
                    <th scope="col">Created</th>
                    <th scope="col">Symbol</th>
                    <th scope="col">When price</th>
                    <th scope="col" class="num">Target price</th>
                    <th scope="col">Status</th>
                    <th scope="col">Triggered</th>
                    <th scope="col">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  @for (alert of alerts(); track alert.alertId) {
                    <tr data-testid="alert-row" [attr.data-alert-id]="alert.alertId">
                      <td class="tp-muted">{{ alert.createdOn | date: 'MMM d, y, h:mm a' }}</td>
                      <td><strong>{{ alert.symbol }}</strong></td>
                      <td data-testid="alert-direction">
                        <span [class.tp-buy]="alert.direction === 'ABOVE'" [class.tp-sell]="alert.direction === 'BELOW'">
                          {{ alert.direction === 'ABOVE' ? 'Rises to or above' : 'Falls to or below' }}
                        </span>
                      </td>
                      <td class="num">{{ alert.targetPrice | currency }}</td>
                      <td><app-status-badge data-testid="alert-status" [status]="alert.status" /></td>
                      <td>
                        @if (alert.triggeredOn) {
                          <span class="tp-num" data-testid="alert-triggered-price">{{ alert.triggeredPrice | currency }}</span>
                          <span class="tp-muted"> · {{ alert.triggeredOn | date: 'MMM d, h:mm a' }}</span>
                        } @else {
                          <span class="tp-muted">—</span>
                        }
                      </td>
                      <td>
                        @if (alert.status === 'ACTIVE') {
                          <button
                            class="tp-btn tp-btn-secondary"
                            type="button"
                            data-testid="alert-cancel"
                            [attr.aria-disabled]="cancellingId() !== null ? 'true' : null"
                            [attr.aria-label]="'Cancel price alert for ' + alert.symbol + ' at ' + alert.targetPrice"
                            (click)="cancel(alert)"
                          >
                            {{ cancellingId() === alert.alertId ? 'Cancelling…' : 'Cancel' }}
                          </button>
                        } @else {
                          <span class="tp-muted">—</span>
                        }
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          }
        </section>

        <section class="tp-panel" aria-labelledby="alert-form-heading">
          <div class="tp-panel-header">
            <h2 id="alert-form-heading">Add price alert</h2>
          </div>
          <div class="tp-panel-body">
            <form class="tp-form" [formGroup]="form" (ngSubmit)="create()">
              @if (formError(); as message) {
                <div class="tp-alert tp-alert-error" role="alert" data-testid="alert-form-error"><span>{{ message }}</span></div>
              }
              @if (successMessage(); as message) {
                <div class="tp-alert tp-alert-success" role="status" data-testid="alert-created"><span>{{ message }}</span></div>
              }

              <div>
                <label class="tp-label" for="alert-symbol">Symbol</label>
                <input
                  class="tp-input"
                  id="alert-symbol"
                  data-testid="alert-symbol"
                  type="text"
                  formControlName="symbol"
                  autocomplete="off"
                  autocapitalize="characters"
                  spellcheck="false"
                  aria-required="true"
                  [attr.aria-invalid]="symbolError() ? 'true' : null"
                  [attr.aria-describedby]="symbolError() ? 'alert-symbol-error' : 'alert-quote'"
                  (blur)="lookUpQuote()"
                />
                @if (symbolError(); as message) {
                  <p class="tp-field-error" id="alert-symbol-error" data-testid="alert-error-symbol">{{ message }}</p>
                } @else {
                  <p class="tp-hint" id="alert-quote" role="status" data-testid="alert-current-price">
                    @if (currentPrice() !== null) {
                      Current price: {{ currentPrice() | currency }}
                    } @else if (quoteStatus()) {
                      {{ quoteStatus() }}
                    } @else {
                      Search by company name or symbol, for example Apple or AAPL.
                    }
                  </p>
                }
                <app-symbol-search-results
                  testIdPrefix="alert"
                  [query]="showSearch() ? values().symbol ?? '' : ''"
                  (picked)="selectStock($event)"
                />
              </div>

              <fieldset class="tp-segmented">
                <legend class="tp-label">Notify me when the price</legend>
                <div class="tp-segmented-options is-full">
                  <input type="radio" id="alert-dir-above" name="direction" value="ABOVE" formControlName="direction" />
                  <label for="alert-dir-above" class="is-buy" data-testid="alert-direction-above">Rises to or above</label>
                  <input type="radio" id="alert-dir-below" name="direction" value="BELOW" formControlName="direction" />
                  <label for="alert-dir-below" class="is-sell" data-testid="alert-direction-below">Falls to or below</label>
                </div>
              </fieldset>

              <div>
                <label class="tp-label" for="alert-target">Target price</label>
                <input
                  class="tp-input tp-num"
                  id="alert-target"
                  data-testid="alert-target"
                  type="number"
                  inputmode="decimal"
                  min="0.01"
                  step="0.01"
                  formControlName="targetPrice"
                  aria-required="true"
                  [attr.aria-invalid]="targetError() ? 'true' : null"
                  [attr.aria-describedby]="targetError() ? 'alert-target-error' : 'alert-trigger-hint'"
                />
                @if (targetError(); as message) {
                  <p class="tp-field-error" id="alert-target-error" data-testid="alert-error-target">{{ message }}</p>
                }
              </div>

              <p class="tp-hint" id="alert-trigger-hint" data-testid="alert-trigger-hint">
                @if (alreadyMet()) {
                  The current price already meets this target, so the alert will fire on the next price update.
                } @else {
                  You'll get one notification on your alert channel the first time the last traded price reaches
                  your target. The alert then stops.
                }
              </p>

              <button
                class="tp-btn tp-btn-primary tp-btn-block"
                data-testid="alert-submit"
                type="submit"
                [attr.aria-disabled]="isSaving() ? 'true' : null"
              >
                @if (isSaving()) {
                  <span class="tp-spinner" aria-hidden="true"></span>
                  Saving alert…
                } @else {
                  Add price alert
                }
              </button>
            </form>
          </div>
        </section>
      </div>
    </div>
  `
})
export class PriceAlertsComponent implements OnInit {
  private readonly tradeApi = inject(TradeApiService);
  private readonly errorMapping = inject(ErrorMappingService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly route = inject(ActivatedRoute);
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly watchlist = inject(WatchlistService);

  protected readonly alerts = signal<PriceAlert[]>([]);
  protected readonly isLoading = signal(false);
  protected readonly isSaving = signal(false);
  protected readonly cancellingId = signal<number | null>(null);
  protected readonly listError = signal('');
  protected readonly formError = signal('');
  protected readonly successMessage = signal('');
  protected readonly currentPrice = signal<number | null>(null);
  protected readonly quoteStatus = signal('');
  private readonly submitted = signal(false);
  private quotedSymbol = '';

  protected readonly form = this.fb.group({
    symbol: this.fb.control('', [Validators.required, Validators.maxLength(20)]),
    direction: this.fb.control<PriceAlertDirection>('ABOVE', Validators.required),
    targetPrice: this.fb.control<number | null>(null, [Validators.required, positive, twoDecimals])
  });

  protected readonly values = toSignal(this.form.valueChanges, { initialValue: this.form.getRawValue() });
  private readonly status = toSignal(this.form.statusChanges, { initialValue: this.form.status });

  // The symbol last chosen from the suggestions (or deep-linked). While the
  // field still holds it the suggestions stay hidden; typing reopens them.
  private readonly pickedSymbol = signal('');
  protected readonly showSearch = computed(() => {
    const query = (this.values().symbol ?? '').trim();
    return query !== '' && query.toUpperCase() !== this.pickedSymbol();
  });

  protected readonly activeCount = computed(
    () => this.alerts().filter((a) => a.status === 'ACTIVE' || a.status === 'TRIGGERING').length
  );

  protected readonly alreadyMet = computed(() => {
    const price = this.currentPrice();
    const target = this.values().targetPrice;
    if (price === null || target === null || target === undefined || !(target > 0)) return false;
    return this.values().direction === 'BELOW' ? price <= target : price >= target;
  });

  protected readonly symbolError = computed(() => {
    this.values();
    this.status();
    const control = this.form.controls.symbol;
    if (!this.submitted() && !control.touched) return '';
    if (control.hasError('required') || !control.value.trim()) return 'Enter a symbol.';
    // Alerts are only allowed on the default instruments in the catalog.
    if (!this.watchlist.catalogReady()) return 'The instrument list is unavailable right now. Try again shortly.';
    if (!this.watchlist.isListedInstrument(control.value)) {
      // Mid-search ("apple"), say nothing until submit, then point at the list.
      if (!this.submitted() && this.watchlist.search(control.value).length > 0) return '';
      return 'Choose a stock from the list of available instruments.';
    }
    if (control.hasError('maxlength')) return 'Symbols are at most 20 characters.';
    return '';
  });

  protected readonly targetError = computed(() => {
    this.values();
    this.status();
    const control = this.form.controls.targetPrice;
    if (!this.submitted() && !control.touched) return '';
    if (control.hasError('required')) return 'Enter a target price.';
    if (control.hasError('positive')) return 'Target price must be greater than zero.';
    if (control.hasError('twoDecimals')) return 'Use at most two decimal places.';
    return '';
  });

  ngOnInit(): void {
    // The watchlist links here with the stock the customer picked, if any.
    this.watchlist.loadCatalog();
    const symbol = this.route.snapshot.queryParamMap.get('symbol');
    if (symbol) {
      this.form.controls.symbol.setValue(symbol.trim().toUpperCase());
      this.pickedSymbol.set(symbol.trim().toUpperCase());
      this.lookUpQuote();
    }
    this.load();
  }

  protected refresh(): void {
    if (!this.isLoading()) {
      this.listError.set('');
      this.load();
    }
  }

  /** Fills the symbol from a suggestion and shows its live price. */
  protected selectStock(stock: WatchlistStock): void {
    const control = this.form.controls.symbol;
    control.setValue(stock.symbol);
    control.markAsDirty();
    this.pickedSymbol.set(stock.symbol);
    this.lookUpQuote();
  }

  /** Shows the live price for the chosen symbol, so picking above/below is easy. */
  protected lookUpQuote(): void {
    const raw = this.form.controls.symbol.value.trim().toUpperCase();
    // Half-typed search text ("APP") has no quote; only look up real instruments.
    const symbol = this.watchlist.catalogReady() && !this.watchlist.isListedInstrument(raw) ? '' : raw;
    if (symbol === this.quotedSymbol) return;
    this.quotedSymbol = symbol;
    this.currentPrice.set(null);
    if (!symbol) {
      this.quoteStatus.set('');
      return;
    }
    this.quoteStatus.set('Looking up the current price…');
    this.tradeApi
      .getQuote(symbol)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (quote) => {
          if (this.quotedSymbol !== symbol) return;
          this.currentPrice.set(quote.price);
          this.quoteStatus.set('');
        },
        error: () => {
          if (this.quotedSymbol !== symbol) return;
          this.quoteStatus.set('No live price for this symbol right now.');
        }
      });
  }

  protected create(): void {
    if (this.isSaving()) return;
    this.submitted.set(true);
    this.formError.set('');
    this.successMessage.set('');
    const symbol = this.form.controls.symbol.value.trim().toUpperCase();
    if (this.form.invalid || !symbol || !this.watchlist.isListedInstrument(symbol)) {
      this.form.markAllAsTouched();
      return;
    }

    const { direction, targetPrice } = this.form.getRawValue();
    this.isSaving.set(true);
    this.tradeApi
      .createPriceAlert({ symbol, direction, targetPrice: targetPrice! })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (created) => {
          this.isSaving.set(false);
          this.alerts.update((list) => [created, ...list]);
          this.successMessage.set(
            `Alert added: ${created.symbol} ${created.direction === 'ABOVE' ? 'rises to or above' : 'falls to or below'} ${created.targetPrice.toFixed(2)}.`
          );
          this.submitted.set(false);
          this.form.reset({ symbol: created.symbol, direction, targetPrice: null });
          this.pickedSymbol.set(created.symbol);
        },
        error: (err: TradeApiError) => {
          this.isSaving.set(false);
          this.formError.set(this.messageFor(err));
        }
      });
  }

  protected cancel(alert: PriceAlert): void {
    if (this.cancellingId() !== null) return;
    this.cancellingId.set(alert.alertId);
    this.listError.set('');
    this.tradeApi
      .cancelPriceAlert(alert.alertId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.cancellingId.set(null);
          this.alerts.update((list) =>
            list.map((a) => (a.alertId === alert.alertId ? { ...a, status: 'CANCELLED' } : a))
          );
        },
        error: (err: TradeApiError) => {
          this.cancellingId.set(null);
          this.listError.set(this.messageFor(err));
          // The alert may have fired in the meantime; show the real state.
          this.load();
        }
      });
  }

  private load(): void {
    this.isLoading.set(true);
    this.tradeApi
      .getPriceAlerts()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (alerts) => {
          this.alerts.set(
            [...alerts].sort((a, b) => new Date(b.createdOn).getTime() - new Date(a.createdOn).getTime())
          );
          this.isLoading.set(false);
        },
        error: (err: TradeApiError) => {
          this.isLoading.set(false);
          this.listError.set(this.messageFor(err));
        }
      });
  }

  private messageFor(err: TradeApiError): string {
    return this.errorMapping.isNetworkError(err.status)
      ? this.errorMapping.getNetworkErrorMessage()
      : this.errorMapping.getErrorMessage(err.errorCode);
  }
}
