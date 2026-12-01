import { Component, DestroyRef, ElementRef, Injector, OnInit, afterNextRender, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { Subscription, timer } from 'rxjs';
import { map, take } from 'rxjs/operators';
import { TradeApiService } from '../../shared/services/trade-api.service';
import { ErrorMappingService } from '../../shared/services/error-mapping.service';
import { MockAuthService } from '../../shared/services/auth.service';
import { Account, AlertChannel, Preferences, TradeApiError } from '../../shared/models/order.models';
import { AuthError } from '../../shared/models/auth.models';

interface Contact {
  email: string;
  phone: string | null;
}

// idle -> credentials (password + new address) -> code (sent to the new
// address) -> idle with the new address shown.
type EmailStep = 'idle' | 'credentials' | 'code';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Codes that mean the current code can no longer be used, so a new one is needed.
const SPENT_CODE_ERRORS = ['OTP-404', 'OTP-410', 'OTP-429', 'VAL-422'];

/**
 * Customer settings: default account, how alerts reach the customer, and the
 * contact details they go to. The account list comes from the account API
 * (never hardcoded); with one account per customer the dropdown holds that
 * account, and the backend validates that a saved default belongs to the
 * caller. The channel is what notifications resolve on every send. Contact
 * details are read from Auth on demand and never stored here.
 *
 * Changing the email takes the current password and a code emailed to the
 * new address; the auth-service enforces both, this screen only guides.
 * The password is held only while the change is in progress (Resend needs
 * it again) and is cleared as soon as it ends.
 */
@Component({
  selector: 'app-settings',
  imports: [FormsModule],
  template: `
    <div class="tp-page">
      <header class="tp-page-header">
        <div>
          <h1>Settings</h1>
          <p>Your default account and how order outcomes reach you.</p>
        </div>
      </header>

      <section class="tp-panel" aria-labelledby="settings-heading" [attr.aria-busy]="isLoading()">
        <div class="tp-panel-header">
          <h2 id="settings-heading">Preferences</h2>
        </div>
        <div class="tp-panel-body">
          @if (isLoading()) {
            <p class="tp-empty">Loading preferences…</p>
          } @else {
            <form class="tp-form" (ngSubmit)="onSave()">
              @if (errorMessage(); as message) {
                <div class="tp-alert tp-alert-error" role="alert" data-testid="settings-error"><span>{{ message }}</span></div>
              }
              @if (successMessage(); as message) {
                <div class="tp-alert tp-alert-success" role="status" data-testid="settings-success"><span>{{ message }}</span></div>
              }

              <div>
                <label class="tp-label" for="default-account">Default account</label>
                <select
                  class="tp-input"
                  id="default-account"
                  data-testid="settings-default-account"
                  [(ngModel)]="defaultAccountId"
                  name="defaultAccountId"
                >
                  @for (id of accountOptions(); track id) {
                    <option [ngValue]="id">{{ accountLabel(id) }}</option>
                  }
                </select>
                <p class="tp-hint">The account the application opens on. Only your own accounts are listed.</p>
              </div>

              <fieldset class="alerts">
                <legend class="tp-label">Alerts</legend>
                <div class="alert-option">
                  <input
                    type="checkbox"
                    id="alert-in-app"
                    checked
                    disabled
                    aria-describedby="alert-in-app-note"
                    data-testid="settings-channel-PUSH"
                  />
                  <label for="alert-in-app">
                    In app
                    <span class="tp-muted" id="alert-in-app-note">(default, always on)</span>
                  </label>
                </div>
                <div class="alert-option">
                  <input
                    type="checkbox"
                    id="alert-email"
                    name="emailAlerts"
                    [ngModel]="emailAlerts()"
                    (ngModelChange)="emailAlerts.set($event)"
                    data-testid="settings-channel-EMAIL"
                  />
                  <label for="alert-email">Email</label>
                </div>
                <p class="tp-hint" data-testid="settings-channel-hint">{{ channelHint() }}</p>
              </fieldset>

              <button
                class="tp-btn tp-btn-primary tp-btn-block"
                data-testid="settings-save"
                type="submit"
                [attr.aria-disabled]="isSaving() ? 'true' : null"
              >
                {{ isSaving() ? 'Saving…' : 'Save preferences' }}
              </button>
            </form>
          }
        </div>
      </section>

      <section class="tp-panel" aria-labelledby="contact-heading" data-testid="settings-contact">
        <div class="tp-panel-header">
          <div>
            <h2 id="contact-heading">Contact details</h2>
            <p>Where alert emails go.</p>
          </div>
          @if (contact() && emailStep() === 'idle') {
            <button class="tp-btn tp-btn-outline" type="button" data-testid="settings-change-email" (click)="startEmailChange()">
              Change email
            </button>
          }
        </div>
        <div class="tp-panel-body">
          @if (emailSuccess(); as message) {
            <div class="tp-alert tp-alert-success" role="status" data-testid="settings-email-success"><span>{{ message }}</span></div>
          }
          @if (emailStep() === 'credentials') {
            <form class="tp-form email-change" (ngSubmit)="requestEmailCode()" data-testid="settings-email-form">
              <p class="tp-hint">Enter your password, then the new address. We'll email a code to the new address to confirm it's yours.</p>
              @if (emailError(); as message) {
                <div class="tp-alert tp-alert-error" role="alert" data-testid="settings-email-error"><span>{{ message }}</span></div>
              }
              <div>
                <label class="tp-label" for="settings-current-password">Current password</label>
                <input
                  class="tp-input"
                  id="settings-current-password"
                  data-testid="settings-current-password"
                  type="password"
                  name="currentPassword"
                  autocomplete="current-password"
                  aria-required="true"
                  [(ngModel)]="currentPassword"
                />
              </div>
              <div>
                <label class="tp-label" for="settings-new-email">New email address</label>
                <input
                  class="tp-input"
                  id="settings-new-email"
                  data-testid="settings-new-email"
                  type="email"
                  name="newEmail"
                  autocomplete="email"
                  maxlength="254"
                  aria-required="true"
                  [(ngModel)]="newEmail"
                />
              </div>
              <div class="tp-actions">
                <button
                  class="tp-btn tp-btn-primary"
                  type="submit"
                  data-testid="settings-send-email-code"
                  [attr.aria-disabled]="emailBusy() ? 'true' : null"
                >
                  @if (emailBusy()) {
                    <span class="tp-spinner" aria-hidden="true"></span>
                    Sending…
                  } @else {
                    Send code
                  }
                </button>
                <button class="tp-btn tp-btn-outline" type="button" data-testid="settings-cancel-email" (click)="cancelEmailChange()">
                  Cancel
                </button>
              </div>
            </form>
          } @else if (emailStep() === 'code') {
            <form class="tp-form email-change" (ngSubmit)="confirmEmailCode()" data-testid="settings-email-code-form">
              <p class="tp-hint" data-testid="settings-email-code-sent">
                We sent a 6-digit code to <strong>{{ pendingEmail() }}</strong>. Enter it to finish changing your email.
              </p>
              @if (emailError(); as message) {
                <div class="tp-alert tp-alert-error" role="alert" data-testid="settings-email-error"><span>{{ message }}</span></div>
              }
              <div>
                <label class="tp-label" for="settings-email-otp">Verification code</label>
                <input
                  class="tp-input"
                  id="settings-email-otp"
                  data-testid="settings-email-otp"
                  type="text"
                  name="emailOtp"
                  inputmode="numeric"
                  maxlength="6"
                  autocomplete="one-time-code"
                  aria-required="true"
                  [(ngModel)]="emailOtp"
                />
              </div>
              <div class="tp-actions">
                <button
                  class="tp-btn tp-btn-primary"
                  type="submit"
                  data-testid="settings-confirm-email"
                  [attr.aria-disabled]="emailBusy() ? 'true' : null"
                >
                  @if (emailBusy()) {
                    <span class="tp-spinner" aria-hidden="true"></span>
                    Confirming…
                  } @else {
                    Confirm
                  }
                </button>
                <button
                  class="tp-btn tp-btn-outline"
                  type="button"
                  data-testid="settings-resend-email-code"
                  [attr.aria-disabled]="emailBusy() || resendCountdown() > 0 ? 'true' : null"
                  (click)="resendEmailCode()"
                >
                  @if (resendCountdown() > 0) {
                    Resend in {{ resendCountdown() }}s
                  } @else {
                    Resend code
                  }
                </button>
                <button class="tp-btn tp-btn-outline" type="button" data-testid="settings-cancel-email" (click)="cancelEmailChange()">
                  Cancel
                </button>
              </div>
            </form>
          }
          @if (contact(); as details) {
            <dl class="contact">
              <div>
                <dt>Email</dt>
                <dd data-testid="settings-email">{{ details.email }}</dd>
              </div>
              <div>
                <dt>Phone</dt>
                <dd data-testid="settings-phone">
                  @if (details.phone) {
                    {{ details.phone }}
                  } @else {
                    <span class="tp-muted">Not provided</span>
                  }
                </dd>
              </div>
            </dl>
          } @else if (contactError()) {
            <p class="tp-muted" data-testid="settings-contact-error">Your contact details couldn't be loaded. Try again later.</p>
          } @else {
            <p class="tp-muted">Loading contact details…</p>
          }
        </div>
      </section>
    </div>
  `,
  styles: [`
    .alerts { border: 0; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 0.5rem; }
    .alert-option { display: flex; align-items: center; gap: 0.5rem; }
    .alert-option input { width: 1.125rem; height: 1.125rem; margin: 0; accent-color: var(--tp-accent); }
    .alert-option input:disabled + label { color: var(--tp-text-muted); }
    .contact { display: grid; gap: 1rem; margin: 0; }
    .contact dt { font-size: 0.8125rem; color: var(--tp-text-muted); }
    .contact dd { margin: 0.125rem 0 0; font-weight: 600; overflow-wrap: anywhere; }
    @media (min-width: 36rem) { .contact { grid-template-columns: 1fr 1fr; } }
    .email-change { margin-bottom: 1.25rem; padding-bottom: 1.25rem; border-bottom: 1px solid var(--tp-border); }
  `]
})
export class SettingsComponent implements OnInit {
  private readonly tradeApi = inject(TradeApiService);
  private readonly auth = inject(MockAuthService);
  private readonly errorMapping = inject(ErrorMappingService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  protected readonly emailStep = signal<EmailStep>('idle');
  protected readonly emailBusy = signal(false);
  protected readonly emailError = signal('');
  protected readonly emailSuccess = signal('');
  protected readonly pendingEmail = signal('');
  protected readonly resendCountdown = signal(0);
  private countdownSub: Subscription | null = null;

  protected currentPassword = '';
  protected newEmail = '';
  protected emailOtp = '';

  protected readonly account = signal<Account | null>(null);
  protected readonly contact = signal<Contact | null>(null);
  protected readonly contactError = signal(false);
  protected readonly isLoading = signal(true);
  protected readonly isSaving = signal(false);
  protected readonly errorMessage = signal('');
  protected readonly successMessage = signal('');
  // In-app alerts are always on (PUSH, the default); email is the opt-in on
  // top (EMAIL). A stored SMS preference, no longer offered, reads as off.
  protected readonly emailAlerts = signal(false);

  protected defaultAccountId: number | null = null;

  protected readonly accountOptions = computed(() => {
    const id = this.account()?.id;
    return id ? [id] : [];
  });

  protected readonly channelHint = computed(() => {
    if (!this.emailAlerts()) {
      return 'Alerts pop up in the app and stay in your inbox. Nothing is emailed.';
    }
    const email = this.contact()?.email;
    return `Alerts pop up in the app and stay in your inbox, and are also emailed${email ? ` to ${email}` : ''}.`;
  });

  ngOnInit(): void {
    this.tradeApi
      .getAccount()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (account) => {
          this.account.set(account);
          if (this.defaultAccountId === null) {
            this.defaultAccountId = account.id;
          }
          this.loadPreferences(account.id);
        },
        error: (err: TradeApiError) => {
          this.isLoading.set(false);
          this.errorMessage.set(this.mapError(err));
        }
      });

    this.auth
      .getContact()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (contact) => this.contact.set({ email: contact.email, phone: contact.phone ?? null }),
        error: () => this.contactError.set(true)
      });

    this.destroyRef.onDestroy(() => this.stopResendCountdown());
  }

  protected startEmailChange(): void {
    this.resetEmailChange();
    this.emailSuccess.set('');
    this.emailStep.set('credentials');
    this.focusAfterRender('#settings-current-password');
  }

  protected cancelEmailChange(): void {
    this.resetEmailChange();
    this.focusAfterRender('[data-testid="settings-change-email"]');
  }

  protected requestEmailCode(): void {
    if (this.emailBusy()) {
      return;
    }
    this.emailError.set('');
    const newEmail = this.newEmail.trim();
    if (!this.currentPassword) {
      this.showEmailError('Enter your current password.', '#settings-current-password');
      return;
    }
    if (!EMAIL_PATTERN.test(newEmail)) {
      this.showEmailError('Enter a valid email address.', '#settings-new-email');
      return;
    }
    if (newEmail.toLowerCase() === this.contact()?.email.trim().toLowerCase()) {
      this.showEmailError('This is already your email address.', '#settings-new-email');
      return;
    }
    this.sendEmailCode(newEmail);
  }

  protected resendEmailCode(): void {
    if (this.emailBusy() || this.resendCountdown() > 0) {
      return;
    }
    this.emailError.set('');
    this.sendEmailCode(this.pendingEmail());
  }

  protected confirmEmailCode(): void {
    if (this.emailBusy()) {
      return;
    }
    this.emailError.set('');
    const otp = this.emailOtp.trim();
    if (!/^\d{6}$/.test(otp)) {
      this.showEmailError('Enter the 6-digit code from the email.', '#settings-email-otp');
      return;
    }
    this.emailBusy.set(true);
    this.auth
      .confirmEmailChange(this.pendingEmail(), otp)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (contact) => {
          this.contact.set({ email: contact.email, phone: contact.phone ?? null });
          this.resetEmailChange();
          this.emailSuccess.set('Your email address has been changed. We sent a notice to your previous address.');
        },
        error: (err: AuthError) => {
          this.emailBusy.set(false);
          if (SPENT_CODE_ERRORS.includes(err.errorCode)) {
            // This code is used up: clear it and let the user ask for another.
            this.emailOtp = '';
            this.stopResendCountdown();
          }
          this.showEmailError(this.emailErrorMessage(err, 'The code could not be checked. Please try again.'), '#settings-email-otp');
        }
      });
  }

  private sendEmailCode(newEmail: string): void {
    this.emailBusy.set(true);
    this.auth
      .requestEmailChange(this.currentPassword, newEmail)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (res) => {
          this.emailBusy.set(false);
          this.pendingEmail.set(newEmail);
          this.emailOtp = '';
          this.emailStep.set('code');
          this.startResendCountdown(res.resendAfter);
          this.focusAfterRender('#settings-email-otp');
        },
        error: (err: AuthError) => {
          this.emailBusy.set(false);
          const onCodeStep = this.emailStep() === 'code';
          if (err.errorCode === 'PWD-403' || err.errorCode === 'AUTH-429') {
            // Only reachable from Resend if the password changed meanwhile;
            // either way the password has to be entered again.
            this.currentPassword = '';
            this.emailStep.set('credentials');
            this.showEmailError(this.emailErrorMessage(err, 'Incorrect password.'), '#settings-current-password');
            return;
          }
          const field = onCodeStep ? '#settings-email-otp' : '#settings-new-email';
          this.showEmailError(this.emailErrorMessage(err, 'We could not send the verification code. Please try again.'), field);
        }
      });
  }

  // The auth-service writes these messages for end users, so they are shown as-is.
  private emailErrorMessage(err: AuthError, fallback: string): string {
    if (this.errorMapping.isNetworkError(err.status)) {
      return this.errorMapping.getNetworkErrorMessage();
    }
    const userFacing = ['OTP-', 'PWD-', 'EMAIL-', 'AUTH-429'].some((prefix) => err.errorCode?.startsWith(prefix));
    if (userFacing && err.message) {
      return err.message;
    }
    if (err.errorCode === 'VAL-422') {
      return this.emailStep() === 'code' && err.message ? err.message : 'Enter a valid email address.';
    }
    return fallback;
  }

  private showEmailError(message: string, focusSelector: string): void {
    this.emailError.set(message);
    this.focusAfterRender(focusSelector);
  }

  private resetEmailChange(): void {
    this.emailStep.set('idle');
    this.emailBusy.set(false);
    this.emailError.set('');
    this.pendingEmail.set('');
    this.currentPassword = '';
    this.newEmail = '';
    this.emailOtp = '';
    this.stopResendCountdown();
  }

  private startResendCountdown(seconds: number): void {
    this.stopResendCountdown();
    this.resendCountdown.set(seconds);
    this.countdownSub = timer(1000, 1000)
      .pipe(
        take(seconds),
        map((tick) => seconds - tick - 1)
      )
      .subscribe((remaining) => this.resendCountdown.set(remaining));
  }

  private stopResendCountdown(): void {
    this.countdownSub?.unsubscribe();
    this.countdownSub = null;
    this.resendCountdown.set(0);
  }

  private focusAfterRender(selector: string): void {
    afterNextRender(() => this.host.nativeElement.querySelector<HTMLElement>(selector)?.focus(), { injector: this.injector });
  }

  protected accountLabel(id: number): string {
    const acc = this.account();
    return acc && acc.id === id ? `${acc.accountId} · ${acc.holderName}` : `Account ${id}`;
  }

  protected onSave(): void {
    if (this.isSaving()) {
      return;
    }
    this.errorMessage.set('');
    this.successMessage.set('');
    const channel: AlertChannel = this.emailAlerts() ? 'EMAIL' : 'PUSH';
    this.isSaving.set(true);
    this.tradeApi
      .updatePreferences({
        ...(this.defaultAccountId !== null ? { defaultAccountId: this.defaultAccountId } : {}),
        alertChannel: channel
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (saved) => {
          this.isSaving.set(false);
          this.defaultAccountId = saved.defaultAccountId ?? this.defaultAccountId;
          this.emailAlerts.set(saved.alertChannel === 'EMAIL');
          this.successMessage.set('Preferences saved.');
        },
        error: (err: TradeApiError) => {
          this.isSaving.set(false);
          this.errorMessage.set(this.mapError(err));
        }
      });
  }

  private loadPreferences(fallbackAccountId: number): void {
    this.tradeApi
      .getPreferences()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (prefs: Preferences) => {
          this.isLoading.set(false);
          this.defaultAccountId = prefs.defaultAccountId ?? fallbackAccountId;
          this.emailAlerts.set(prefs.alertChannel === 'EMAIL');
        },
        error: (err: TradeApiError) => {
          this.isLoading.set(false);
          this.errorMessage.set(this.mapError(err));
        }
      });
  }

  private mapError(err: TradeApiError): string {
    return this.errorMapping.isNetworkError(err.status)
      ? this.errorMapping.getNetworkErrorMessage()
      : this.errorMapping.getErrorMessage(err.errorCode);
  }
}
