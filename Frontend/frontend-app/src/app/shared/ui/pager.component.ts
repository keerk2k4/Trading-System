import { Component, computed, input, model } from '@angular/core';

/**
 * Previous/next pager under a table. `page` is 1-based and two-way bound;
 * the pager hides itself when everything fits on one page.
 */
@Component({
  selector: 'app-pager',
  template: `
    @if (pageCount() > 1) {
      <nav class="pager" [attr.aria-label]="label()">
        <span class="tp-muted tp-num" role="status" data-testid="pager-range">
          {{ first() }}–{{ last() }} of {{ total() }}
        </span>
        <div class="pager-buttons">
          <button
            class="tp-btn tp-btn-secondary"
            type="button"
            data-testid="pager-prev"
            [disabled]="current() === 1"
            (click)="page.set(current() - 1)"
          >
            Previous
          </button>
          <span class="tp-num" data-testid="pager-page">Page {{ current() }} of {{ pageCount() }}</span>
          <button
            class="tp-btn tp-btn-secondary"
            type="button"
            data-testid="pager-next"
            [disabled]="current() === pageCount()"
            (click)="page.set(current() + 1)"
          >
            Next
          </button>
        </div>
      </nav>
    }
  `,
  styles: [`
    .pager {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 0.75rem;
      padding: 0.75rem 1.25rem;
      border-top: 1px solid var(--tp-border);
      font-size: 0.8125rem;
    }
    .pager-buttons { display: flex; align-items: center; gap: 0.75rem; }
  `]
})
export class PagerComponent {
  readonly total = input.required<number>();
  readonly pageSize = input(10);
  readonly label = input('Pages');
  readonly page = model(1);

  protected readonly pageCount = computed(() => Math.max(1, Math.ceil(this.total() / this.pageSize())));
  /** Clamped, so a shrinking list never leaves the pager past its last page. */
  protected readonly current = computed(() => Math.min(Math.max(1, this.page()), this.pageCount()));
  protected readonly first = computed(() => (this.current() - 1) * this.pageSize() + 1);
  protected readonly last = computed(() => Math.min(this.current() * this.pageSize(), this.total()));
}

/** The rows of a 1-based page, clamped to the last page. */
export function pageOf<T>(rows: T[], page: number, pageSize = 10): T[] {
  const pageCount = Math.max(1, Math.ceil(rows.length / pageSize));
  const current = Math.min(Math.max(1, page), pageCount);
  return rows.slice((current - 1) * pageSize, current * pageSize);
}
