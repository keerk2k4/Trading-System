import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import { POLL_INTERVAL_MS, POLL_MAX_DURATION_MS, ViewOrdersComponent } from './view-orders.component';
import { TradeApiService } from '../../../shared/services/trade-api.service';
import { Order } from '../../../shared/models/order.models';

function order(orderId: string, createdOn: string, extra: Partial<Order> = {}): Order {
  return {
    orderId,
    accountId: 6,
    symbol: 'AAPL',
    side: 'BUY',
    quantity: 10,
    price: 150,
    executedPrice: null,
    status: 'NEW',
    idempotencyKey: `key-${orderId}`,
    createdOn,
    ...extra
  };
}

describe('ViewOrdersComponent', () => {
  let tradeApi: jasmine.SpyObj<TradeApiService>;
  let fixture: ComponentFixture<ViewOrdersComponent>;
  let page: HTMLElement;

  function create(): void {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: TradeApiService, useValue: tradeApi }
      ]
    });
    fixture = TestBed.createComponent(ViewOrdersComponent);
    page = fixture.nativeElement;
    fixture.detectChanges();
  }

  const rows = () => Array.from(page.querySelectorAll('tbody tr'));

  beforeEach(() => {
    tradeApi = jasmine.createSpyObj<TradeApiService>('TradeApiService', ['getOrders', 'cancelOrder', 'updateOrder']);
    tradeApi.getOrders.and.returnValue(
      of([
        order('ORD-OLD', '2026-01-01T10:00:00Z'),
        order('ORD-NEW', '2026-02-01T10:00:00Z', { side: 'SELL', status: 'FILLED', executedPrice: 151.5 })
      ])
    );
  });

  it('lists orders newest first with side, fill price and status in words', () => {
    create();

    expect(tradeApi.getOrders).toHaveBeenCalledWith({ status: undefined });
    expect(rows().length).toBe(2);
    expect(rows()[0].textContent).toContain('ORD-NEW');
    expect(rows()[0].textContent).toContain('Sell');
    expect(rows()[0].textContent).toContain('$151.50');
    expect(rows()[0].textContent).toContain('Filled');
    expect(rows()[1].textContent).toContain('—');
  });

  it('shows realized P&L in green or red for filled sells and a muted dash otherwise', () => {
    tradeApi.getOrders.and.returnValue(
      of([
        order('ORD-BUY', '2026-01-01T10:00:00Z', { status: 'FILLED', executedPrice: 100 }),
        order('ORD-WIN', '2026-01-02T10:00:00Z', {
          side: 'SELL', status: 'FILLED', executedPrice: 108.5, realizedPnl: 200, realizedPnlPercent: 8.5
        }),
        order('ORD-LOSS', '2026-01-03T10:00:00Z', {
          side: 'SELL', status: 'FILLED', executedPrice: 96, realizedPnl: -8, realizedPnlPercent: -4
        })
      ])
    );
    create();

    const cell = (row: Element, id: string) => row.querySelector(`[data-testid="${id}"] app-pnl-value`)!;
    const [loss, win, buy] = rows();
    expect(cell(win, 'order-realized-pnl').textContent?.trim()).toBe('+$200.00');
    expect(cell(win, 'order-realized-pnl-percent').textContent?.trim()).toBe('+8.50%');
    expect(cell(win, 'order-realized-pnl').classList).toContain('tp-positive');
    expect(cell(loss, 'order-realized-pnl').textContent?.trim()).toBe('-$8.00');
    expect(cell(loss, 'order-realized-pnl-percent').textContent?.trim()).toBe('-4.00%');
    expect(cell(loss, 'order-realized-pnl-percent').classList).toContain('tp-negative');
    expect(cell(buy, 'order-realized-pnl').textContent?.trim()).toBe('—');
    expect(cell(buy, 'order-realized-pnl-percent').classList).toContain('tp-muted');
  });

  it('shows a mapped error message when the API fails', () => {
    tradeApi.getOrders.and.returnValue(throwError(() => ({ errorCode: 'ACC-403', message: '', status: 403 })));
    create();

    expect(page.querySelector('[role="alert"]')?.textContent).toContain('not active');
  });

  it('shows Created as the last column and has no actions column', () => {
    create();

    const headers = Array.from(page.querySelectorAll('thead th')).map((th) => th.textContent?.trim());
    expect(headers[headers.length - 1]).toBe('Created');
    expect(headers).not.toContain('Actions');
  });

  describe('order card', () => {
    const testId = (id: string) => page.querySelector<HTMLElement>(`[data-testid="${id}"]`);
    const click = (id: string) => {
      testId(id)!.click();
      fixture.detectChanges();
    };
    const dialog = (id: string) => testId(id) as HTMLDialogElement;
    const type = (id: string, value: string) => {
      const input = testId(id) as HTMLInputElement;
      input.value = value;
      input.dispatchEvent(new Event('input'));
      fixture.detectChanges();
    };

    beforeEach(() => {
      tradeApi.getOrders.and.returnValue(
        of([
          order('ORD-NEW', '2026-02-01T10:00:00Z', { orderType: 'LIMIT' }),
          order('ORD-DONE', '2026-01-01T10:00:00Z', { status: 'FILLED', executedPrice: 150 })
        ])
      );
      tradeApi.cancelOrder.and.returnValue(of({}) as ReturnType<TradeApiService['cancelOrder']>);
      tradeApi.updateOrder.and.returnValue(of({}) as ReturnType<TradeApiService['updateOrder']>);
    });

    afterEach(() => fixture.destroy());

    it('opens for a NEW order when its row is clicked, with its details', () => {
      create();

      (rows()[0] as HTMLElement).click();
      fixture.detectChanges();

      expect(dialog('order-detail').open).toBe(true);
      expect(testId('order-detail-id')?.textContent).toContain('ORD-NEW');
      expect(testId('order-detail-quantity')?.textContent).toContain('10');
      expect(testId('order-edit')).not.toBeNull();
      expect(testId('order-cancel')).not.toBeNull();
    });

    it('does not open for an order that is no longer NEW', () => {
      create();

      (rows()[1] as HTMLElement).click();
      fixture.detectChanges();

      expect(dialog('order-detail').open).toBe(false);
      expect(rows()[1].querySelector('[data-testid="order-open"]')).toBeNull();
    });

    it('closes from the close button', () => {
      create();
      click('order-open');

      click('order-detail-close');

      expect(dialog('order-detail').open).toBe(false);
    });

    it('asks for confirmation before cancelling, and only then calls the API', () => {
      create();
      click('order-open');

      click('order-cancel');
      expect(dialog('order-confirm').open).toBe(true);
      expect(tradeApi.cancelOrder).not.toHaveBeenCalled();

      click('order-confirm-yes');
      expect(tradeApi.cancelOrder).toHaveBeenCalledOnceWith('ORD-NEW');
      expect(dialog('order-detail').open).toBe(false);
    });

    it('sends nothing when the cancellation is declined', () => {
      create();
      click('order-open');
      click('order-cancel');

      click('order-confirm-no');

      expect(dialog('order-confirm').open).toBe(false);
      expect(dialog('order-detail').open).toBe(true);
      expect(tradeApi.cancelOrder).not.toHaveBeenCalled();
    });

    it('makes quantity and limit price editable, then confirms the changes before updating', () => {
      create();
      click('order-open');

      click('order-edit');
      type('order-edit-quantity', '25');
      type('order-edit-price', '149.5');
      click('order-edit-save');

      expect(dialog('order-confirm').open).toBe(true);
      expect(testId('order-confirm-changes')?.textContent).toContain('25');
      expect(testId('order-confirm-changes')?.textContent).toContain('$149.50');
      expect(tradeApi.updateOrder).not.toHaveBeenCalled();

      click('order-confirm-yes');
      expect(tradeApi.updateOrder).toHaveBeenCalledOnceWith('ORD-NEW', { quantity: 25, price: 149.5 });
    });

    it('does not ask to confirm an update that changes nothing or is invalid', () => {
      create();
      click('order-open');
      click('order-edit');

      click('order-edit-save');
      expect(testId('order-action-error')?.textContent).toContain('Change the quantity or limit price first.');

      type('order-edit-quantity', '0');
      click('order-edit-save');
      expect(testId('order-action-error')?.textContent).toContain('whole number greater than 0');

      expect(dialog('order-confirm').open).toBe(false);
      expect(tradeApi.updateOrder).not.toHaveBeenCalled();
    });

    it('offers only Cancel order for a NEW market order', () => {
      tradeApi.getOrders.and.returnValue(
        of([order('ORD-MKT', '2026-02-01T10:00:00Z', { orderType: 'MARKET', price: null })])
      );
      create();
      click('order-open');

      expect(testId('order-edit')).toBeNull();
      expect(testId('order-cancel')).not.toBeNull();
    });
  });

  describe('auto-polling', () => {
    const newOrder = () => order('ORD-1', '2026-01-01T10:00:00Z');
    const filledOrder = () => order('ORD-1', '2026-01-01T10:00:00Z', { status: 'FILLED', executedPrice: 150 });

    it('re-reads the orders every 5 seconds while one is NEW', fakeAsync(() => {
      tradeApi.getOrders.and.returnValue(of([newOrder()]));
      create();

      expect(fixture.componentInstance.isPolling()).toBe(true);
      expect(tradeApi.getOrders).toHaveBeenCalledTimes(1);

      tick(POLL_INTERVAL_MS);
      expect(tradeApi.getOrders).toHaveBeenCalledTimes(2);
      tick(POLL_INTERVAL_MS);
      expect(tradeApi.getOrders).toHaveBeenCalledTimes(3);

      fixture.destroy();
    }));

    it('only ever repeats the GET, never placing an order again', fakeAsync(() => {
      tradeApi = jasmine.createSpyObj<TradeApiService>('TradeApiService', ['getOrders', 'placeOrder', 'cancelOrder', 'updateOrder']);
      tradeApi.getOrders.and.returnValue(of([newOrder()]));
      create();

      tick(POLL_INTERVAL_MS * 3);

      expect(tradeApi.placeOrder).not.toHaveBeenCalled();
      fixture.destroy();
    }));

    it('stops once every order has reached a final status', fakeAsync(() => {
      tradeApi.getOrders.and.returnValue(of([newOrder()]));
      create();

      tradeApi.getOrders.and.returnValue(of([filledOrder()]));
      tick(POLL_INTERVAL_MS);
      expect(fixture.componentInstance.isPolling()).toBe(false);

      tick(POLL_INTERVAL_MS * 3);
      expect(tradeApi.getOrders).toHaveBeenCalledTimes(2);
    }));

    it('stops when the component is destroyed', fakeAsync(() => {
      tradeApi.getOrders.and.returnValue(of([newOrder()]));
      create();

      fixture.destroy();
      tick(POLL_INTERVAL_MS * 3);

      expect(fixture.componentInstance.isPolling()).toBe(false);
      expect(tradeApi.getOrders).toHaveBeenCalledTimes(1);
    }));

    it('gives up after 5 minutes even if an order stays NEW', fakeAsync(() => {
      tradeApi.getOrders.and.returnValue(of([newOrder()]));
      create();

      tick(POLL_MAX_DURATION_MS);
      expect(fixture.componentInstance.isPolling()).toBe(false);
      const calls = tradeApi.getOrders.calls.count();
      expect(calls).toBeLessThanOrEqual(POLL_MAX_DURATION_MS / POLL_INTERVAL_MS);

      tick(POLL_INTERVAL_MS * 3);
      expect(tradeApi.getOrders.calls.count()).toBe(calls);
    }));
  });
});
