import { Component, DestroyRef, ElementRef, OnInit, computed, inject, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { CurrencyPipe, DatePipe, DecimalPipe } from '@angular/common';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { TradeApiService } from '../../../shared/services/trade-api.service';
import { ErrorMappingService } from '../../../shared/services/error-mapping.service';
import { StatusBadgeComponent } from '../../../shared/ui/status-badge.component';
import { PnlValueComponent } from '../../../shared/ui/pnl-value.component';
import { Order, OrderStatus, TradeApiError } from '../../../shared/models/order.models';

const STATUS_FILTERS: { value: OrderStatus | ''; label: string }[] = [
  { value: '', label: 'All' },
  { value: 'NEW', label: 'New' },
  { value: 'FILLED', label: 'Filled' },
  { value: 'REJECTED', label: 'Rejected' },
  { value: 'CANCELLED', label: 'Cancelled' }
];

// While any order is still NEW the blotter re-reads the list so fills and
// rejections show up without a manual refresh. Polling gives up after
// POLL_MAX_DURATION_MS so a stuck order cannot keep it going forever.
export const POLL_INTERVAL_MS = 5_000;
export const POLL_MAX_DURATION_MS = 5 * 60_000;

type ConfirmAction = 'cancel' | 'update';

/** One field the user changed in the order card, for the confirmation summary. */
interface OrderChange {
  label: string;
  from: string;
  to: string;
}

/**
 * Order blotter. A NEW order's row opens an order card (a modal dialog) with
 * the order's details and two actions: Update makes the quantity and, for a
 * LIMIT order, the limit price editable; Cancel order cancels it. Both ask
 * for confirmation in a second dialog before calling the Trade API.
 */
@Component({
  selector: 'app-view-orders',
  imports: [ReactiveFormsModule, RouterLink, CurrencyPipe, DatePipe, DecimalPipe, StatusBadgeComponent, PnlValueComponent],
  template: `
    <div class="tp-page">
      <header class="tp-page-header">
        <div>
          <h1>Orders</h1>
          <p>Every order on your account, newest first. Select a new order to update or cancel it.</p>
        </div>
        <div class="tp-actions">
          <button
            class="tp-btn tp-btn-secondary tp-btn-icon-refresh"
            data-icon
            type="button"
            [attr.aria-disabled]="isRefreshing() ? 'true' : null"
            data-testid="orders-refresh"
            (click)="refreshOrders()"
          >
            {{ isRefreshing() ? 'Refreshing…' : 'Refresh' }}
          </button>
          <a class="tp-btn tp-btn-primary tp-btn-icon-plus" data-icon routerLink="/orders/new" data-testid="orders-new">New order</a>
        </div>
      </header>

      <section class="tp-panel" aria-labelledby="orders-heading" [attr.aria-busy]="isRefreshing()">
        <div class="tp-panel-header">
          <div>
            <h2 id="orders-heading">Order blotter</h2>
            <p class="tp-num" role="status" data-testid="orders-count">
              {{ isRefreshing() ? 'Loading orders…' : orders().length + (orders().length === 1 ? ' order' : ' orders') }}
            </p>
          </div>
          <fieldset class="tp-segmented">
            <legend class="sr-only">Filter by status</legend>
            <div class="tp-segmented-options">
              @for (filter of statusFilters; track filter.value) {
                <input
                  type="radio"
                  name="status-filter"
                  [id]="'status-' + (filter.value || 'all')"
                  [value]="filter.value"
                  [formControl]="statusFilter"
                />
                <label [for]="'status-' + (filter.value || 'all')" [attr.data-testid]="'orders-filter-' + (filter.value || 'ALL')">{{ filter.label }}</label>
              }
            </div>
          </fieldset>
        </div>

        @if (errorMessage(); as message) {
          <div class="tp-panel-body">
            <div class="tp-alert tp-alert-error" role="alert" data-testid="orders-error"><span>{{ message }}</span></div>
          </div>
        } @else if (orders().length === 0) {
          @if (!isRefreshing()) {
            <div class="tp-empty" data-testid="orders-empty">
              @if (statusFilter.value) {
                <strong>No {{ statusFilter.value.toLowerCase() }} orders</strong>
                Try another status filter.
              } @else {
                <strong>No orders yet</strong>
                <a class="tp-link" routerLink="/orders/new">Place your first order</a>
              }
            </div>
          }
        } @else {
          <div class="tp-table-wrap" tabindex="0" role="region" aria-label="Orders table">
            <table class="tp-table">
              <thead>
                <tr>
                  <th scope="col">Order ID</th>
                  <th scope="col">Symbol</th>
                  <th scope="col">Side</th>
                  <th scope="col">Type</th>
                  <th scope="col" class="num">Quantity</th>
                  <th scope="col" class="num">Limit price</th>
                  <th scope="col" class="num">Fill price</th>
                  <th scope="col">Status</th>
                  <th scope="col" class="num">Realized P&amp;L</th>
                  <th scope="col" class="num">P&amp;L %</th>
                  <th scope="col">Created</th>
                </tr>
              </thead>
              <tbody>
                @for (order of orders(); track order.orderId) {
                  <!-- A NEW order's whole row opens its card; the order ID is
                       also a real button so keyboard and screen-reader users
                       can reach it. -->
                  <tr
                    data-testid="order-row"
                    [attr.data-order-id]="order.orderId"
                    [class.is-openable]="order.status === 'NEW'"
                    (click)="order.status === 'NEW' && openOrder(order)"
                  >
                    <td class="tp-mono">
                      @if (order.status === 'NEW') {
                        <button
                          type="button"
                          class="order-open"
                          data-testid="order-open"
                          [attr.data-order-id]="order.orderId"
                          [attr.aria-label]="'Open order ' + order.orderId + ', ' + order.symbol"
                          (click)="openOrder(order); $event.stopPropagation()"
                        >{{ order.orderId }}</button>
                      } @else {
                        {{ order.orderId }}
                      }
                    </td>
                    <td><strong>{{ order.symbol }}</strong></td>
                    <td>
                      <span [class.tp-buy]="order.side === 'BUY'" [class.tp-sell]="order.side === 'SELL'">
                        <strong>{{ order.side === 'BUY' ? 'Buy' : 'Sell' }}</strong>
                      </span>
                    </td>
                    <td data-testid="order-type">{{ order.orderType ?? 'LIMIT' }}</td>
                    <td class="num">{{ order.quantity | number }}</td>
                    <td class="num">{{ (order.price | currency) ?? '—' }}</td>
                    <td class="num">{{ (order.executedPrice | currency) ?? '—' }}</td>
                    <td><app-status-badge data-testid="order-status" [status]="order.status" /></td>
                    <!-- Only FILLED SELL orders realise P&L; everything else shows a muted dash. -->
                    <td class="num" data-testid="order-realized-pnl"><app-pnl-value [value]="order.realizedPnl" /></td>
                    <td class="num" data-testid="order-realized-pnl-percent"><app-pnl-value kind="percent" [value]="order.realizedPnlPercent" /></td>
                    <td class="tp-muted" data-testid="order-created">{{ order.createdOn | date: 'MMM d, y, h:mm a' }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }

        <details class="guide" data-testid="status-guide">
          <summary>What do the statuses mean?</summary>
          <dl>
            <div><dt><app-status-badge status="NEW" /></dt><dd>Submitted and waiting for execution. Limit orders stay here about 15 seconds; select one to update or cancel it. Market orders fill immediately.</dd></div>
            <div><dt><app-status-badge status="FILLED" /></dt><dd>Executed successfully. Positions update at once; holdings follow after about 15 seconds of settlement.</dd></div>
            <div><dt><app-status-badge status="REJECTED" /></dt><dd>Rejected by the system.</dd></div>
            <div><dt><app-status-badge status="CANCELLED" /></dt><dd>Cancelled by you or the system.</dd></div>
          </dl>
        </details>
      </section>
    </div>

    <!-- Order card. A native modal dialog: it traps focus, closes on Esc and
         returns focus to the row that opened it. -->
    <dialog
      #detailDialog
      class="order-dialog"
      aria-labelledby="order-detail-heading"
      data-testid="order-detail"
      (close)="closeOrder()"
    >
      @if (selectedOrder(); as order) {
        <article class="tp-panel order-card">
          <header class="tp-panel-header">
            <div>
              <h2 id="order-detail-heading">Order · {{ order.symbol }}</h2>
              <p class="tp-mono" data-testid="order-detail-id">{{ order.orderId }}</p>
            </div>
            <button
              type="button"
              class="order-close"
              aria-label="Close order details"
              data-testid="order-detail-close"
              (click)="detailDialog.close()"
            >
              <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M4 4l8 8M12 4l-8 8" /></svg>
            </button>
          </header>

          <div class="tp-panel-body">
            @if (order.status !== 'NEW') {
              <div class="tp-alert tp-alert-info order-notice" role="status" data-testid="order-detail-final">
                <span>This order is now {{ order.status.toLowerCase().replace('_', ' ') }} and can no longer be changed.</span>
              </div>
            }

            <dl class="tp-details">
              <div><dt>Status</dt><dd><app-status-badge data-testid="order-detail-status" [status]="order.status" /></dd></div>
              <div>
                <dt>Side</dt>
                <dd>
                  <span [class.tp-buy]="order.side === 'BUY'" [class.tp-sell]="order.side === 'SELL'">
                    {{ order.side === 'BUY' ? 'Buy' : 'Sell' }}
                  </span>
                </dd>
              </div>
              <div><dt>Type</dt><dd>{{ order.orderType ?? 'LIMIT' }}</dd></div>
              <div>
                <dt>
                  @if (isEditing()) {
                    <label for="order-edit-quantity">Quantity</label>
                  } @else {
                    Quantity
                  }
                </dt>
                <dd>
                  @if (isEditing()) {
                    <input
                      id="order-edit-quantity"
                      class="tp-input tp-num order-field"
                      type="number"
                      min="1"
                      step="1"
                      inputmode="numeric"
                      data-testid="order-edit-quantity"
                      [value]="editQuantity()"
                      (input)="editQuantity.set($any($event.target).valueAsNumber)"
                    />
                  } @else {
                    <span data-testid="order-detail-quantity">{{ order.quantity | number }}</span>
                  }
                </dd>
              </div>
              <div>
                <dt>
                  @if (isEditing() && isLimit(order)) {
                    <label for="order-edit-price">Limit price</label>
                  } @else {
                    Limit price
                  }
                </dt>
                <dd>
                  @if (isEditing() && isLimit(order)) {
                    <input
                      id="order-edit-price"
                      class="tp-input tp-num order-field"
                      type="number"
                      min="0.01"
                      step="0.01"
                      inputmode="decimal"
                      data-testid="order-edit-price"
                      [value]="editPrice()"
                      (input)="editPrice.set($any($event.target).valueAsNumber)"
                    />
                  } @else {
                    <span data-testid="order-detail-price">{{ (order.price | currency) ?? '—' }}</span>
                  }
                </dd>
              </div>
              <div><dt>Fill price</dt><dd>{{ (order.executedPrice | currency) ?? '—' }}</dd></div>
              <div><dt>Created</dt><dd>{{ order.createdOn | date: 'MMM d, y, h:mm:ss a' }}</dd></div>
            </dl>

            @if (isEditing()) {
              <p class="tp-hint">Change the quantity, the limit price or both.</p>
            }

            @if (actionError(); as message) {
              <div class="tp-alert tp-alert-error order-notice" role="alert" data-testid="order-action-error">
                <span>{{ message }}</span>
              </div>
            }
          </div>

          @if (order.status === 'NEW') {
            <footer class="order-card-actions">
              @if (isEditing()) {
                <button
                  type="button"
                  class="tp-btn tp-btn-secondary"
                  data-testid="order-edit-discard"
                  (click)="cancelEdit()"
                >
                  Discard changes
                </button>
                <button
                  type="button"
                  class="tp-btn tp-btn-primary"
                  data-testid="order-edit-save"
                  [attr.aria-disabled]="isActing() ? 'true' : null"
                  (click)="requestUpdate(order)"
                >
                  {{ isActing() ? 'Saving…' : 'Save changes' }}
                </button>
              } @else {
                <!-- Market orders fill immediately, so only a limit order can be updated. -->
                @if (isLimit(order)) {
                  <button
                    type="button"
                    class="tp-btn tp-btn-secondary"
                    data-testid="order-edit"
                    [attr.aria-disabled]="isActing() ? 'true' : null"
                    (click)="startEdit(order)"
                  >
                    Update
                  </button>
                }
                <button
                  type="button"
                  class="tp-btn tp-btn-danger"
                  data-testid="order-cancel"
                  [attr.aria-disabled]="isActing() ? 'true' : null"
                  (click)="requestCancel()"
                >
                  {{ isActing() ? 'Working…' : 'Cancel order' }}
                </button>
              }
            </footer>
          }
        </article>
      }
    </dialog>

    <!-- Confirmation, shown above the order card before any call to the API. -->
    <dialog
      #confirmDialog
      class="order-dialog confirm-dialog"
      role="alertdialog"
      aria-labelledby="order-confirm-heading"
      aria-describedby="order-confirm-text"
      data-testid="order-confirm"
      (close)="confirmAction.set(null)"
    >
      @if (confirmAction(); as action) {
        <div class="tp-panel confirm-card" [class.is-danger]="action === 'cancel'">
          <div class="tp-panel-body">
            <h2 id="order-confirm-heading" class="confirm-title">
              {{ action === 'cancel' ? 'Cancel this order?' : 'Update this order?' }}
            </h2>
            <div id="order-confirm-text" class="confirm-text">
              @if (action === 'cancel') {
                <p>
                  The {{ selectedOrder()?.side === 'BUY' ? 'buy' : 'sell' }} order for
                  {{ selectedOrder()?.quantity | number }} {{ selectedOrder()?.symbol }} will be cancelled.
                  This cannot be undone.
                </p>
              } @else {
                <p>The order will be sent with these changes:</p>
                <ul class="confirm-changes" data-testid="order-confirm-changes">
                  @for (change of pendingChanges(); track change.label) {
                    <li>
                      <span class="change-label">{{ change.label }}</span>
                      <s>{{ change.from }}</s>
                      <span aria-hidden="true">→</span>
                      <span class="sr-only">to</span>
                      <strong>{{ change.to }}</strong>
                    </li>
                  }
                </ul>
              }
            </div>
            <div class="confirm-actions">
              <button
                type="button"
                class="tp-btn tp-btn-secondary"
                data-testid="order-confirm-no"
                (click)="confirmDialog.close()"
              >
                {{ action === 'cancel' ? 'Keep order' : 'Go back' }}
              </button>
              <button
                type="button"
                class="tp-btn"
                [class.btn-destructive]="action === 'cancel'"
                [class.tp-btn-primary]="action === 'update'"
                data-testid="order-confirm-yes"
                (click)="confirm()"
              >
                {{ action === 'cancel' ? 'Yes, cancel order' : 'Yes, update order' }}
              </button>
            </div>
          </div>
        </div>
      }
    </dialog>
  `,
  styles: [`
    .guide { border-top: 1px solid var(--tp-border); font-size: 0.875rem; }
    .guide summary {
      padding: 0.75rem 1.25rem; font-weight: 500; color: var(--tp-text-muted); cursor: pointer;
    }
    .guide summary:hover { color: var(--tp-text); }
    .guide summary:focus-visible { outline: 2px solid var(--tp-focus); outline-offset: -2px; }
    .guide dl { display: grid; gap: 0.625rem; padding: 0 1.25rem 1rem; }
    .guide dl > div { display: grid; grid-template-columns: 6.5rem 1fr; align-items: center; gap: 0.75rem; }
    .guide dd { color: var(--tp-text-muted); }

    tr.is-openable { cursor: pointer; }
    .order-open {
      padding: 0; font: inherit; color: var(--tp-link); text-decoration: underline;
      text-decoration-thickness: 1px; text-underline-offset: 0.25em;
    }
    .order-open:focus-visible { outline: 2px solid var(--tp-focus); outline-offset: 2px; }

    /* margin: auto re-centres the dialog (the global reset zeroes margins). */
    .order-dialog {
      margin: auto; width: min(30rem, calc(100vw - 2rem)); max-height: calc(100dvh - 2rem);
      padding: 0; color: var(--tp-text); background: none; border: 0; overflow: visible;
    }
    .order-dialog::backdrop { background-color: rgba(5, 9, 30, 0.6); }
    .order-card, .confirm-card { box-shadow: var(--tp-shadow); border-color: var(--tp-border-strong); }
    .order-card { border-top: 3px solid var(--tp-accent); max-height: calc(100dvh - 2rem); overflow-y: auto; }
    .order-card .tp-panel-header p { margin-top: 0.25rem; overflow-wrap: anywhere; }
    .order-close {
      display: grid; place-items: center; flex: none; width: 2.25rem; height: 2.25rem;
      color: var(--tp-text-muted); border: 1px solid var(--tp-border); border-radius: var(--tp-radius);
    }
    .order-close:hover { color: var(--tp-text); background-color: var(--tp-surface-raised); }
    .order-close:focus-visible { outline: 2px solid var(--tp-focus); outline-offset: 2px; }
    .order-close svg { width: 1rem; height: 1rem; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; }
    .order-notice { margin-bottom: 1rem; }
    .order-notice:last-child { margin: 1rem 0 0; }
    .tp-details dd { display: flex; justify-content: flex-end; align-items: center; }
    .order-field { width: 9rem; min-height: 2.25rem; padding: 0.25rem 0.5rem; text-align: right; }
    .order-card-actions {
      display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 0.5rem;
      padding: 0.875rem 1.25rem; border-top: 1px solid var(--tp-border);
      background-color: color-mix(in srgb, var(--tp-surface-raised) 55%, var(--tp-surface));
    }

    .confirm-dialog { width: min(26rem, calc(100vw - 2rem)); }
    .confirm-card { border-top: 3px solid var(--tp-accent); }
    .confirm-card.is-danger { border-top-color: var(--swag-negative); }
    .confirm-title { font-size: 1rem; }
    .confirm-text { margin-top: 0.75rem; font-size: 0.875rem; color: var(--tp-text-muted); }
    .confirm-changes { display: grid; gap: 0.375rem; margin: 0.625rem 0 0; padding: 0; list-style: none; color: var(--tp-text); }
    .confirm-changes li { display: flex; flex-wrap: wrap; align-items: baseline; gap: 0.5rem; }
    .confirm-changes .change-label { min-width: 7.5rem; }
    .confirm-changes span, .confirm-changes s { color: var(--tp-text-muted); }
    /* A plain red fill: cancelling is destructive, but it is not a Sell. */
    .btn-destructive { color: #ffffff; background-color: var(--swag-brown-red); border-color: var(--swag-brown-red); }
    .btn-destructive:hover { background-color: var(--swag-burnt-tangerine); border-color: var(--swag-burnt-tangerine); }
    .confirm-actions { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 0.5rem; margin-top: 1.5rem; }
  `]
})
export class ViewOrdersComponent implements OnInit {
  private readonly orderService = inject(TradeApiService);
  private readonly errorMapping = inject(ErrorMappingService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly detailDialog = viewChild.required<ElementRef<HTMLDialogElement>>('detailDialog');
  private readonly confirmDialog = viewChild.required<ElementRef<HTMLDialogElement>>('confirmDialog');

  protected readonly statusFilters = STATUS_FILTERS;
  protected readonly statusFilter = new FormControl<OrderStatus | ''>('', { nonNullable: true });

  protected readonly orders = signal<Order[]>([]);
  protected readonly isRefreshing = signal(false);
  protected readonly errorMessage = signal('');

  // Cancel/update state. Only NEW orders open a card; MARKET orders execute
  // immediately so their window is effectively zero, LIMIT orders have ~15s.
  protected readonly isActing = signal(false);
  protected readonly actionError = signal('');
  protected readonly actionOrderId = signal<string | null>(null);
  protected readonly editingOrderId = signal<string | null>(null);
  protected readonly editQuantity = signal<number | null>(null);
  protected readonly editPrice = signal<number | null>(null);

  // The order card. It follows the polled list, so a NEW order that fills or
  // is rejected while open shows its new status and loses its actions. The
  // snapshot keeps it on screen if a status filter drops it from the list.
  private readonly selectedOrderId = signal<string | null>(null);
  private readonly selectedSnapshot = signal<Order | null>(null);
  protected readonly selectedOrder = computed(() => {
    const id = this.selectedOrderId();
    if (!id) {
      return null;
    }
    return this.orders().find((order) => order.orderId === id) ?? this.selectedSnapshot();
  });
  protected readonly isEditing = computed(() => {
    const order = this.selectedOrder();
    return !!order && order.status === 'NEW' && this.editingOrderId() === order.orderId;
  });

  /** The action awaiting confirmation; null while no confirmation is shown. */
  protected readonly confirmAction = signal<ConfirmAction | null>(null);

  /** What an update would change, listed in the confirmation. */
  protected readonly pendingChanges = computed<OrderChange[]>(() => {
    const order = this.selectedOrder();
    if (!order) {
      return [];
    }
    const changes: OrderChange[] = [];
    const quantity = this.editQuantity();
    if (isNumber(quantity) && quantity !== order.quantity) {
      changes.push({ label: 'Quantity', from: String(order.quantity), to: String(quantity) });
    }
    const price = this.editPrice();
    if (this.isLimit(order) && isNumber(price) && price !== order.price) {
      changes.push({ label: 'Limit price', from: money(order.price), to: money(price) });
    }
    return changes;
  });

  /** True while the blotter is re-reading the list every POLL_INTERVAL_MS. */
  readonly isPolling = signal(false);
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private pollStartedAt = 0;

  constructor() {
    this.statusFilter.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => this.loadOrders());
    this.destroyRef.onDestroy(() => this.stopPolling());
  }

  ngOnInit(): void {
    this.loadOrders();
  }

  protected refreshOrders(): void {
    if (!this.isRefreshing()) {
      this.loadOrders();
    }
  }

  protected isLimit(order: Order): boolean {
    return (order.orderType ?? 'LIMIT') === 'LIMIT';
  }

  /** Open the order card for a NEW order. */
  protected openOrder(order: Order): void {
    this.cancelEdit();
    this.actionOrderId.set(null);
    this.selectedOrderId.set(order.orderId);
    this.selectedSnapshot.set(order);
    const dialog = this.detailDialog().nativeElement;
    if (!dialog.open) {
      dialog.showModal();
    }
  }

  /** Runs whenever the card closes (close button, Esc or after a successful action). */
  protected closeOrder(): void {
    this.cancelEdit();
    this.selectedOrderId.set(null);
    this.selectedSnapshot.set(null);
  }

  protected requestCancel(): void {
    if (this.isActing()) {
      return;
    }
    this.actionError.set('');
    this.openConfirm('cancel');
  }

  /** Check the edited values, then ask for confirmation before saving. */
  protected requestUpdate(order: Order): void {
    if (this.isActing()) {
      return;
    }
    const quantity = this.editQuantity();
    const price = this.isLimit(order) ? this.editPrice() : null;
    if (isNumber(quantity) && (quantity < 1 || !Number.isInteger(quantity))) {
      this.actionError.set('Quantity must be a whole number greater than 0.');
      return;
    }
    if (isNumber(price) && price <= 0) {
      this.actionError.set('Limit price must be greater than 0.');
      return;
    }
    if (this.pendingChanges().length === 0) {
      this.actionError.set('Change the quantity or limit price first.');
      return;
    }
    this.actionError.set('');
    this.openConfirm('update');
  }

  /** The user confirmed: only now is the Trade API called. */
  protected confirm(): void {
    const action = this.confirmAction();
    const order = this.selectedOrder();
    this.confirmDialog().nativeElement.close();
    if (!action || !order) {
      return;
    }
    if (action === 'cancel') {
      this.cancelOrder(order);
    } else {
      this.saveEdit(order);
    }
  }

  /** Cancel a NEW order. The blotter re-reads afterwards so the terminal state shows. */
  protected cancelOrder(order: Order): void {
    if (this.isActing()) {
      return;
    }
    this.isActing.set(true);
    this.actionError.set('');
    this.actionOrderId.set(order.orderId);
    this.orderService.cancelOrder(order.orderId).subscribe({
      next: () => {
        this.isActing.set(false);
        this.actionOrderId.set(null);
        this.closeCard();
        this.loadOrders(true);
      },
      error: (err: TradeApiError) => {
        this.isActing.set(false);
        this.actionError.set(
          this.errorMapping.isNetworkError(err.status)
            ? this.errorMapping.getNetworkErrorMessage()
            : this.errorMapping.getErrorMessage(err.errorCode)
        );
      }
    });
  }

  /** Make the card's quantity (and limit price) editable, seeded with the current values. */
  protected startEdit(order: Order): void {
    if (this.isActing()) {
      return;
    }
    this.actionError.set('');
    this.actionOrderId.set(null);
    this.editingOrderId.set(order.orderId);
    this.editQuantity.set(order.quantity);
    this.editPrice.set(order.price ?? null);
  }

  protected cancelEdit(): void {
    this.editingOrderId.set(null);
    this.editQuantity.set(null);
    this.editPrice.set(null);
    this.actionError.set('');
  }

  /** Save quantity and/or limit price for a NEW order. */
  protected saveEdit(order: Order): void {
    if (this.isActing()) {
      return;
    }
    const quantity = this.editQuantity();
    const price = this.isLimit(order) ? this.editPrice() : null;
    if ((quantity === null || Number.isNaN(quantity)) && (price === null || Number.isNaN(price as number))) {
      this.actionError.set('Enter a new quantity or price.');
      return;
    }
    this.isActing.set(true);
    this.actionError.set('');
    this.actionOrderId.set(order.orderId);
    this.orderService
      .updateOrder(order.orderId, {
        ...(quantity !== null && !Number.isNaN(quantity) && quantity !== order.quantity ? { quantity } : {}),
        ...(price !== null && !(Number.isNaN(price as number)) && price !== order.price ? { price: price as number } : {})
      })
      .subscribe({
        next: () => {
          this.isActing.set(false);
          this.actionOrderId.set(null);
          this.closeCard();
          this.loadOrders(true);
        },
        error: (err: TradeApiError) => {
          this.isActing.set(false);
          this.actionError.set(
            this.errorMapping.isNetworkError(err.status)
              ? this.errorMapping.getNetworkErrorMessage()
              : this.errorMapping.getErrorMessage(err.errorCode)
          );
        }
      });
  }

  private openConfirm(action: ConfirmAction): void {
    this.confirmAction.set(action);
    const dialog = this.confirmDialog().nativeElement;
    if (!dialog.open) {
      dialog.showModal();
    }
  }

  /** Close the card; its (close) handler resets the card state. */
  private closeCard(): void {
    const dialog = this.detailDialog().nativeElement;
    if (dialog.open) {
      dialog.close();
    } else {
      this.closeOrder();
    }
  }

  // A background poll leaves the loading state alone, so the table and its
  // live status message do not flicker every few seconds.
  private loadOrders(background = false): void {
    if (!background) {
      this.isRefreshing.set(true);
    }
    this.errorMessage.set('');

    // Read-only: polling only ever repeats this GET, never the order POST.
    this.orderService
      .getOrders({ status: this.statusFilter.value || undefined })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (orders) => {
          // Sort by createdOn descending (newest first)
          this.orders.set(
            [...orders].sort((a, b) => new Date(b.createdOn).getTime() - new Date(a.createdOn).getTime())
          );
          this.isRefreshing.set(false);
          this.updatePolling(orders);
        },
        error: (err: TradeApiError) => {
          this.orders.set([]);
          this.isRefreshing.set(false);
          this.stopPolling();
          this.errorMessage.set(
            this.errorMapping.isNetworkError(err.status)
              ? this.errorMapping.getNetworkErrorMessage()
              : this.errorMapping.getErrorMessage(err.errorCode)
          );
        }
      });
  }

  private updatePolling(orders: Order[]): void {
    if (!orders.some((order) => order.status === 'NEW')) {
      this.stopPolling();
      return;
    }
    if (this.pollTimer !== null) {
      return;
    }
    this.pollStartedAt = Date.now();
    this.pollTimer = setInterval(() => this.poll(), POLL_INTERVAL_MS);
    this.isPolling.set(true);
  }

  private poll(): void {
    if (Date.now() - this.pollStartedAt >= POLL_MAX_DURATION_MS) {
      this.stopPolling();
      return;
    }
    // Skip a tick while a user-triggered load is still in flight.
    if (!this.isRefreshing()) {
      this.loadOrders(true);
    }
  }

  private stopPolling(): void {
    if (this.pollTimer !== null) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    this.isPolling.set(false);
  }
}

function isNumber(value: number | null | undefined): value is number {
  return typeof value === 'number' && !Number.isNaN(value);
}

function money(value: number | null | undefined): string {
  return isNumber(value) ? `$${value.toFixed(2)}` : '—';
}
