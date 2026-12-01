import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import { HoldingsComponent } from './holdings.component';
import { TradeApiService } from '../../shared/services/trade-api.service';

describe('HoldingsComponent', () => {
  let tradeApi: jasmine.SpyObj<TradeApiService>;
  let fixture: ComponentFixture<HoldingsComponent>;
  let page: HTMLElement;

  function create(): void {
    TestBed.configureTestingModule({
      providers: [provideRouter([]), { provide: TradeApiService, useValue: tradeApi }]
    });
    fixture = TestBed.createComponent(HoldingsComponent);
    page = fixture.nativeElement;
    fixture.detectChanges();
  }

  beforeEach(() => {
    tradeApi = jasmine.createSpyObj<TradeApiService>('TradeApiService', ['getHoldings']);
    tradeApi.getHoldings.and.returnValue(
      of([
        { accountId: 6, symbol: 'ACME', quantity: 100, averageCost: 25, currentPrice: 27, marketValue: 2700, unrealizedPnl: 200, unrealizedPnlPercent: 8 }
      ])
    );
  });

  it('lists settled holdings like the positions table', () => {
    create();

    const rows = page.querySelectorAll('[data-testid="holding-row"]');
    expect(rows.length).toBe(1);
    expect(rows[0].textContent).toContain('ACME');
    expect(page.querySelector('[data-testid="holdings-count"]')?.textContent).toContain('1 holding');
  });

  it('explains the empty state and links to positions', () => {
    tradeApi.getHoldings.and.returnValue(of([]));
    create();

    expect(page.querySelector('[data-testid="holdings-empty"]')?.textContent).toContain('No settled holdings');
    expect(page.querySelector('[data-testid="holdings-to-positions"]')).not.toBeNull();
  });

  it('shows a mapped error when the API fails', () => {
    tradeApi.getHoldings.and.returnValue(throwError(() => ({ errorCode: 'ACC-403', message: '', status: 403 })));
    create();

    expect(page.querySelector('[role="alert"]')?.textContent).toContain('not active');
  });

  it('shows 10 rows a page, highest average cost first', () => {
    const many = Array.from({ length: 12 }, (_, i) => ({
      accountId: 6, symbol: 'S' + i, quantity: 1, averageCost: (i + 1) * 10,
      currentPrice: 1, marketValue: 1, unrealizedPnl: 0, unrealizedPnlPercent: 0
    }));
    tradeApi.getHoldings.and.returnValue(of(many));
    create();

    const symbols = () =>
      Array.from(page.querySelectorAll('[data-testid="holding-row"]')).map((r) => r.getAttribute('data-symbol'));
    expect(symbols().length).toBe(10);
    expect(symbols()[0]).toBe('S11');
    expect(page.querySelector('[data-testid="pager-range"]')?.textContent).toContain('1–10 of 12');

    (page.querySelector('[data-testid="pager-next"]') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(symbols()).toEqual(['S1', 'S0']);
  });

  it('hides the pager when everything fits on one page', () => {
    create();

    expect(page.querySelector('[data-testid="pager-next"]')).toBeNull();
  });
});
