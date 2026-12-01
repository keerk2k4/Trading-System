import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import { AdvisorComponent } from './advisor.component';
import { TradeApiService } from '../../shared/services/trade-api.service';
import { PortfolioApiService } from '../../shared/services/portfolio-api.service';
import { Advice } from '../../shared/models/portfolio.models';
import { Account } from '../../shared/models/order.models';

describe('AdvisorComponent', () => {
  let tradeApi: jasmine.SpyObj<TradeApiService>;
  let portfolioApi: jasmine.SpyObj<PortfolioApiService>;
  let fixture: ComponentFixture<AdvisorComponent>;
  let page: HTMLElement;

  function adviceFor(targetReturn: number): Advice {
    return {
      targetReturn,
      horizonDays: 63,
      status: 'profit',
      summary: ['Your holdings are up 33.3%.', `Chance of making at least ${Math.round(targetReturn * 100)}% more: 40%.`],
      holdings: [
        {
          symbol: 'AAPL',
          action: 'TRIM',
          actionLabel: 'Trim',
          instruction: 'Sell 5 shares',
          reasons: ['You are up 33.3% on this stock.', 'Set a stop-loss at $190.00.']
        },
        { symbol: 'NVDA', action: 'HOLD', actionLabel: 'Hold', instruction: null, reasons: ['No change needed: keep holding.'] }
      ]
    };
  }

  function create(): void {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: TradeApiService, useValue: tradeApi },
        { provide: PortfolioApiService, useValue: portfolioApi }
      ]
    });
    fixture = TestBed.createComponent(AdvisorComponent);
    page = fixture.nativeElement;
    fixture.detectChanges();
  }

  const all = (testId: string) => Array.from(page.querySelectorAll(`[data-testid="${testId}"]`));
  const text = (testId: string) => page.querySelector(`[data-testid="${testId}"]`)?.textContent?.trim() ?? '';

  beforeEach(() => {
    tradeApi = jasmine.createSpyObj<TradeApiService>('TradeApiService', ['getAccount']);
    portfolioApi = jasmine.createSpyObj<PortfolioApiService>('PortfolioApiService', ['getAdvice']);
    tradeApi.getAccount.and.returnValue(of({ id: 6 } as Account));
    portfolioApi.getAdvice.and.callFake((_accountId: number, targetReturn: number) => of(adviceFor(targetReturn)));
  });

  it('asks the trade API for advice on the account at the default 5% target', () => {
    create();
    expect(portfolioApi.getAdvice).toHaveBeenCalledOnceWith(6, 0.05);
  });

  it('shows the disclaimer, the summary and the advice with its reasons', () => {
    create();
    expect(text('advisor-disclaimer')).toContain('not financial advice');
    expect(all('advisor-summary')[0].querySelectorAll('li').length).toBe(2);
    const cards = all('advice-card');
    expect(cards.map((c) => c.getAttribute('data-symbol'))).toEqual(['AAPL', 'NVDA']);
    expect(cards[0].querySelector('[data-testid="advice-action"]')?.textContent?.trim()).toBe('Trim');
    expect(cards[0].querySelector('[data-testid="advice-instruction"]')?.textContent?.trim()).toBe('Sell 5 shares');
    expect(cards[0].querySelectorAll('.reasons li').length).toBe(2);
    expect(cards[1].querySelector('[data-testid="advice-instruction"]')).toBeNull();
  });

  it('shows only the headings until a section is opened', () => {
    create();
    const details = all('advice-card') as HTMLDetailsElement[];
    const overview = page.querySelector('[data-testid="advisor-overview"]') as HTMLDetailsElement;
    expect(overview.open).toBeFalse();
    expect(details.every((d) => !d.open)).toBeTrue();
    // The heading alone already says what to do.
    expect(details[0].querySelector('summary')?.textContent).toContain('Trim');
    expect(details[0].querySelector('summary')?.textContent).toContain('Sell 5 shares');

    (details[0].querySelector('summary') as HTMLElement).click();
    fixture.detectChanges();

    expect(details[0].open).toBeTrue();
    expect(details[1].open).toBeFalse();
  });

  it('expands and collapses every section at once', () => {
    create();
    const button = page.querySelector('[data-testid="advisor-toggle-all"]') as HTMLButtonElement;
    expect(button.textContent?.trim()).toBe('Expand all');

    button.click();
    fixture.detectChanges();
    expect((all('advice-card') as HTMLDetailsElement[]).every((d) => d.open)).toBeTrue();
    expect((page.querySelector('[data-testid="advisor-overview"]') as HTMLDetailsElement).open).toBeTrue();
    expect(button.textContent?.trim()).toBe('Collapse all');

    button.click();
    fixture.detectChanges();
    expect((all('advice-card') as HTMLDetailsElement[]).every((d) => !d.open)).toBeTrue();
  });

  it('keeps an opened section open when the advice is refreshed', () => {
    create();
    (all('advice-card')[0].querySelector('summary') as HTMLElement).click();
    fixture.detectChanges();

    (page.querySelector('[data-testid="advisor-refresh"]') as HTMLButtonElement).click();
    fixture.detectChanges();

    expect((all('advice-card')[0] as HTMLDetailsElement).open).toBeTrue();
  });

  it('asks again when the target return changes', fakeAsync(() => {
    create();
    const input = page.querySelector('[data-testid="advisor-target"]') as HTMLInputElement;
    input.value = '25';
    input.dispatchEvent(new Event('input'));
    tick(300);
    fixture.detectChanges();
    expect(portfolioApi.getAdvice).toHaveBeenCalledTimes(2);
    expect(portfolioApi.getAdvice.calls.mostRecent().args).toEqual([6, 0.25]);
    expect(page.textContent).toContain('at least 25% more');
  }));

  it('asks again at the same target when Refresh advice is clicked', () => {
    create();
    portfolioApi.getAdvice.and.returnValue(
      of({ ...adviceFor(0.05), holdings: [{ ...adviceFor(0.05).holdings[0], action: 'HOLD', actionLabel: 'Hold', instruction: null }] })
    );
    (page.querySelector('[data-testid="advisor-refresh"]') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(portfolioApi.getAdvice).toHaveBeenCalledTimes(2);
    expect(portfolioApi.getAdvice.calls.mostRecent().args).toEqual([6, 0.05]);
    expect(text('advisor-updated')).toContain('Based on your holdings at');
    expect(all('advice-card').length).toBe(1);
    expect(page.querySelector('[data-testid="advice-instruction"]')).toBeNull();
  });

  it('shows an error when the account cannot be loaded', () => {
    tradeApi.getAccount.and.returnValue(throwError(() => ({ errorCode: 'ACC-404', message: '', status: 404 })));
    create();
    expect(text('advisor-error')).toBeTruthy();
    expect(portfolioApi.getAdvice).not.toHaveBeenCalled();
    expect(all('advice-card').length).toBe(0);
  });

  it('shows an error when the advisor is unavailable', () => {
    portfolioApi.getAdvice.and.returnValue(throwError(() => ({ errorCode: 'ADV-503', message: '', status: 503 })));
    create();
    expect(text('advisor-error')).toContain('could not analyse');
    expect(all('advice-card').length).toBe(0);
  });
});
