import { Component, computed, inject, input, output } from '@angular/core';
import { CurrencyPipe } from '@angular/common';
import { WatchlistService } from '../services/watchlist.service';
import { WatchlistStock } from '../models/watchlist.models';

/**
 * Suggestions under a symbol field: the same name-or-symbol filter as the
 * watchlist page, over the same instrument catalog. The host form owns the
 * field and decides when to show this (`query` empty hides it); picking a row
 * emits the stock so the host can fill its own control.
 *
 * Test ids are `<testIdPrefix>-search-row|select|empty|status`, so existing
 * screens keep theirs.
 */
@Component({
  selector: 'app-symbol-search-results',
  imports: [CurrencyPipe],
  template: `
    <span class="sr-only" role="status" [attr.data-testid]="testIdPrefix() + '-search-status'">{{ status() }}</span>
    @if (trimmed()) {
      <div class="results" role="region" aria-label="Matching stocks">
        @if (results().length === 0) {
          <p class="tp-muted" [attr.data-testid]="testIdPrefix() + '-search-empty'">No stocks match “{{ trimmed() }}”.</p>
        } @else {
          <ul class="result-list">
            @for (stock of results(); track stock.symbol) {
              <li class="result-row" [attr.data-testid]="testIdPrefix() + '-search-row'">
                <div class="identity">
                  <strong>{{ stock.symbol }}</strong>
                  <span class="tp-muted">{{ stock.companyName }}</span>
                </div>
                <span class="tp-num">{{ stock.price | currency }}</span>
                <button
                  class="tp-btn tp-btn-secondary"
                  type="button"
                  [attr.data-testid]="testIdPrefix() + '-search-select'"
                  [attr.data-symbol]="stock.symbol"
                  [attr.aria-label]="'Select ' + stock.symbol + ', ' + stock.companyName"
                  (click)="picked.emit(stock)"
                >
                  Select
                </button>
              </li>
            }
          </ul>
        }
      </div>
    }
  `,
  styles: [`
    .results { margin-top: 0.5rem; }
    .result-list { list-style: none; padding: 0; margin: 0; display: flex; flex-direction: column; gap: 0.5rem; }
    .result-row {
      display: flex; align-items: center; gap: 0.75rem; padding: 0.5rem 0.75rem;
      border: 1px solid var(--tp-border); border-radius: var(--tp-radius); background-color: var(--tp-surface-raised);
    }
    .identity { display: flex; flex-direction: column; min-width: 0; flex: 1; }
    .identity span { font-size: 0.8125rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  `]
})
export class SymbolSearchResultsComponent {
  private readonly watchlist = inject(WatchlistService);

  readonly query = input('');
  readonly maxResults = input(6);
  readonly testIdPrefix = input('symbol');
  readonly picked = output<WatchlistStock>();

  protected readonly trimmed = computed(() => this.query().trim());
  protected readonly results = computed(() =>
    this.trimmed() ? this.watchlist.search(this.trimmed()).slice(0, this.maxResults()) : []
  );
  // Read by screen readers, which cannot see the result list appear.
  protected readonly status = computed(() => {
    if (!this.trimmed()) {
      return '';
    }
    const count = this.results().length;
    return count === 0 ? 'No stocks match.' : `${count} ${count === 1 ? 'stock matches' : 'stocks match'}.`;
  });
}
