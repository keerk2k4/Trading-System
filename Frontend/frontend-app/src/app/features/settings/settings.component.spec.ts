import { ComponentFixture, TestBed, discardPeriodicTasks, fakeAsync, flushMicrotasks, tick } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import { SettingsComponent } from './settings.component';
import { TradeApiService } from '../../shared/services/trade-api.service';
import { MockAuthService } from '../../shared/services/auth.service';

describe('SettingsComponent', () => {
  let tradeApi: jasmine.SpyObj<TradeApiService>;
  let auth: jasmine.SpyObj<MockAuthService>;
  let fixture: ComponentFixture<SettingsComponent>;
  let page: HTMLElement;

  const el = <T extends HTMLElement>(selector: string) => page.querySelector<T>(selector)!;
  const text = (testId: string) => el(`[data-testid="${testId}"]`)?.textContent?.trim() ?? '';

  async function create(): Promise<void> {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: TradeApiService, useValue: tradeApi },
        { provide: MockAuthService, useValue: auth }
      ]
    });
    fixture = TestBed.createComponent(SettingsComponent);
    page = fixture.nativeElement;
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  const inApp = () => el<HTMLInputElement>('[data-testid="settings-channel-PUSH"]');
  const email = () => el<HTMLInputElement>('[data-testid="settings-channel-EMAIL"]');

  async function toggleEmail(): Promise<void> {
    email().click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  async function save(): Promise<void> {
    el('form').dispatchEvent(new Event('submit'));
    await fixture.whenStable();
    fixture.detectChanges();
  }

  beforeEach(() => {
    tradeApi = jasmine.createSpyObj<TradeApiService>('TradeApiService', ['getAccount', 'getPreferences', 'updatePreferences']);
    tradeApi.getAccount.and.returnValue(
      of({ id: 6, accountId: 'ACC-6', holderName: 'keerk', cashBalance: 1000, status: 'ACTIVE', version: 1, lastUpdated: '' })
    );
    tradeApi.getPreferences.and.returnValue(of({ accountId: 6, defaultAccountId: 6, alertChannel: 'PUSH' }));
    tradeApi.updatePreferences.and.returnValue(of({ accountId: 6, defaultAccountId: 6, alertChannel: 'EMAIL' }));
    auth = jasmine.createSpyObj<MockAuthService>('MockAuthService', ['getContact']);
    auth.getContact.and.returnValue(of({ email: 'keerk@example.com', phone: '+919876543210' }));
  });

  it('loads the account and the stored preferences into the form', async () => {
    await create();

    expect(el<HTMLSelectElement>('[data-testid="settings-default-account"]').selectedOptions[0].textContent).toContain('ACC-6');
    expect(email().checked).toBe(false);
  });

  it('shows in-app alerts as the default, always on and not selectable', async () => {
    await create();

    expect(inApp().checked).toBe(true);
    expect(inApp().disabled).toBe(true);
    expect(el('label[for="alert-in-app"]').textContent).toContain('(default, always on)');
    expect(page.querySelector('[data-testid="settings-channel-SMS"]')).toBeNull();
  });

  it('ticks email for a stored EMAIL preference, with in-app still on', async () => {
    tradeApi.getPreferences.and.returnValue(of({ accountId: 6, defaultAccountId: 6, alertChannel: 'EMAIL' }));
    await create();

    expect(email().checked).toBe(true);
    expect(inApp().checked).toBe(true);
  });

  it('describes what is chosen, and changes when email is ticked', async () => {
    await create();
    expect(text('settings-channel-hint')).toContain('Nothing is emailed');

    await toggleEmail();

    expect(text('settings-channel-hint')).toContain('also emailed to keerk@example.com');
  });

  it('shows the email and phone alerts go to', async () => {
    await create();

    expect(text('settings-email')).toBe('keerk@example.com');
    expect(text('settings-phone')).toBe('+919876543210');
  });

  it('says when no phone was given, and when contact details cannot be loaded', async () => {
    auth.getContact.and.returnValue(of({ email: 'keerk@example.com', phone: null }));
    await create();
    expect(text('settings-phone')).toBe('Not provided');

    TestBed.resetTestingModule();
    auth.getContact.and.returnValue(throwError(() => ({ status: 503 })));
    await create();
    expect(text('settings-contact-error')).toContain("couldn't be loaded");
  });

  it('reads a stored channel that is no longer offered (SMS) as email off, and saves in-app only', async () => {
    tradeApi.getPreferences.and.returnValue(of({ accountId: 6, defaultAccountId: 6, alertChannel: 'SMS' }));
    tradeApi.updatePreferences.and.returnValue(of({ accountId: 6, defaultAccountId: 6, alertChannel: 'PUSH' }));
    await create();

    expect(email().checked).toBe(false);
    await save();

    expect(tradeApi.updatePreferences).toHaveBeenCalledWith(jasmine.objectContaining({ alertChannel: 'PUSH' }));
  });

  it('saves email as EMAIL (in app and email) and confirms', async () => {
    await create();

    await toggleEmail();
    await save();

    expect(tradeApi.updatePreferences).toHaveBeenCalledWith(
      jasmine.objectContaining({ defaultAccountId: 6, alertChannel: 'EMAIL' })
    );
    expect(text('settings-success')).toContain('Preferences saved.');
    expect(email().checked).toBe(true);
  });

  it('turns email off again by saving PUSH (in app only)', async () => {
    tradeApi.getPreferences.and.returnValue(of({ accountId: 6, defaultAccountId: 6, alertChannel: 'EMAIL' }));
    tradeApi.updatePreferences.and.returnValue(of({ accountId: 6, defaultAccountId: 6, alertChannel: 'PUSH' }));
    await create();

    await toggleEmail();
    await save();

    expect(tradeApi.updatePreferences).toHaveBeenCalledWith(jasmine.objectContaining({ alertChannel: 'PUSH' }));
    expect(email().checked).toBe(false);
    expect(inApp().checked).toBe(true);
  });

  it('shows a mapped error when saving fails', async () => {
    tradeApi.updatePreferences.and.returnValue(throwError(() => ({ errorCode: 'ORD-409', message: '', status: 409 })));
    await create();

    el('form').dispatchEvent(new Event('submit'));
    await fixture.whenStable();
    fixture.detectChanges();

    expect(el('[role="alert"]')?.textContent).toBeTruthy();
  });

  describe('changing the email', () => {
    // resendAfter 0 starts no countdown timer, so whenStable() settles.
    const CODE_SENT = { message: 'sent', expiresIn: 600, resendAfter: 0 };

    beforeEach(() => {
      auth = jasmine.createSpyObj<MockAuthService>('MockAuthService', [
        'getContact',
        'requestEmailChange',
        'confirmEmailChange'
      ]);
      auth.getContact.and.returnValue(of({ email: 'keerk@example.com', phone: '+919876543210' }));
      auth.requestEmailChange.and.returnValue(of(CODE_SENT));
      auth.confirmEmailChange.and.returnValue(of({ email: 'keerk.new@example.com', phone: '+919876543210' }));
    });

    async function settle(): Promise<void> {
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
    }

    async function click(testId: string): Promise<void> {
      el(`[data-testid="${testId}"]`).click();
      await settle();
    }

    function type(testId: string, value: string): void {
      const input = el<HTMLInputElement>(`[data-testid="${testId}"]`);
      input.value = value;
      input.dispatchEvent(new Event('input'));
      // As in the browser, where each keystroke runs change detection.
      fixture.detectChanges();
    }

    async function submit(testId: string): Promise<void> {
      el(`[data-testid="${testId}"]`).dispatchEvent(new Event('submit'));
      await settle();
    }

    async function requestCode(password = 'correct horse battery staple', newEmail = 'keerk.new@example.com'): Promise<void> {
      await click('settings-change-email');
      type('settings-current-password', password);
      type('settings-new-email', newEmail);
      await submit('settings-email-form');
    }

    it('asks for the current password and the new address after Change email', async () => {
      await create();
      expect(page.querySelector('[data-testid="settings-email-form"]')).toBeNull();

      await click('settings-change-email');

      expect(el<HTMLInputElement>('[data-testid="settings-current-password"]').type).toBe('password');
      expect(el<HTMLInputElement>('[data-testid="settings-new-email"]').type).toBe('email');
      expect(page.querySelector('[data-testid="settings-change-email"]')).toBeNull();
    });

    it('sends the password and new address, then confirms the code sent there and shows the new email', async () => {
      await create();

      await requestCode();
      expect(auth.requestEmailChange).toHaveBeenCalledWith('correct horse battery staple', 'keerk.new@example.com');
      expect(text('settings-email-code-sent')).toContain('keerk.new@example.com');

      type('settings-email-otp', '654321');
      await submit('settings-email-code-form');

      expect(auth.confirmEmailChange).toHaveBeenCalledWith('keerk.new@example.com', '654321');
      expect(text('settings-email')).toBe('keerk.new@example.com');
      expect(text('settings-email-success')).toContain('notice to your previous address');
      expect(page.querySelector('[data-testid="settings-email-code-form"]')).toBeNull();
    });

    it('shows a wrong password, stays on the first step and clears the password', async () => {
      auth.requestEmailChange.and.returnValue(
        throwError(() => ({ errorCode: 'PWD-403', message: 'Incorrect password.', status: 403 }))
      );
      await create();

      await requestCode('wrong password');

      expect(text('settings-email-error')).toBe('Incorrect password.');
      expect(el<HTMLInputElement>('[data-testid="settings-current-password"]').value).toBe('');
      expect(page.querySelector('[data-testid="settings-email-code-form"]')).toBeNull();
    });

    it('checks the address before calling the server: invalid, or the current one', async () => {
      await create();

      await requestCode('correct horse battery staple', 'not-an-email');
      expect(text('settings-email-error')).toBe('Enter a valid email address.');

      type('settings-new-email', 'keerk@example.com');
      await submit('settings-email-form');
      expect(text('settings-email-error')).toBe('This is already your email address.');

      expect(auth.requestEmailChange).not.toHaveBeenCalled();
    });

    it("shows a wrong code's message, and clears a code that can no longer be used", async () => {
      await create();
      await requestCode();

      auth.confirmEmailChange.and.returnValue(
        throwError(() => ({ errorCode: 'OTP-400', message: 'Incorrect verification code. 4 attempts remaining.', status: 400 }))
      );
      type('settings-email-otp', '000000');
      await submit('settings-email-code-form');
      expect(text('settings-email-error')).toBe('Incorrect verification code. 4 attempts remaining.');
      expect(text('settings-email')).toBe('keerk@example.com');

      auth.confirmEmailChange.and.returnValue(
        throwError(() => ({ errorCode: 'OTP-410', message: 'The verification code has expired. Request a new code.', status: 410 }))
      );
      await submit('settings-email-code-form');
      expect(text('settings-email-error')).toContain('expired');
      expect(el<HTMLInputElement>('[data-testid="settings-email-otp"]').value).toBe('');
    });

    it('Cancel leaves the email unchanged and forgets what was typed', async () => {
      await create();
      await requestCode();

      await click('settings-cancel-email');

      expect(page.querySelector('[data-testid="settings-email-code-form"]')).toBeNull();
      expect(text('settings-email')).toBe('keerk@example.com');
      expect(auth.confirmEmailChange).not.toHaveBeenCalled();

      await click('settings-change-email');
      expect(el<HTMLInputElement>('[data-testid="settings-current-password"]').value).toBe('');
    });

    it('waits out the resend cooldown, then resends to the same address', fakeAsync(() => {
      auth.requestEmailChange.and.returnValue(of({ ...CODE_SENT, resendAfter: 60 }));
      TestBed.configureTestingModule({
        providers: [
          provideRouter([]),
          { provide: TradeApiService, useValue: tradeApi },
          { provide: MockAuthService, useValue: auth }
        ]
      });
      fixture = TestBed.createComponent(SettingsComponent);
      page = fixture.nativeElement;
      fixture.detectChanges();
      flushMicrotasks();

      el('[data-testid="settings-change-email"]').click();
      fixture.detectChanges();
      flushMicrotasks();
      type('settings-current-password', 'correct horse battery staple');
      type('settings-new-email', 'keerk.new@example.com');
      el('[data-testid="settings-email-form"]').dispatchEvent(new Event('submit'));
      fixture.detectChanges();

      const resend = () => el('[data-testid="settings-resend-email-code"]');
      expect(resend().textContent).toContain('Resend in 60s');
      expect(resend().getAttribute('aria-disabled')).toBe('true');

      tick(60_000);
      fixture.detectChanges();
      expect(resend().textContent).toContain('Resend code');

      auth.requestEmailChange.and.returnValue(of(CODE_SENT));
      resend().click();
      fixture.detectChanges();

      expect(auth.requestEmailChange).toHaveBeenCalledTimes(2);
      expect(auth.requestEmailChange.calls.mostRecent().args).toEqual(['correct horse battery staple', 'keerk.new@example.com']);
      discardPeriodicTasks();
    }));
  });
});
