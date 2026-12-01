import { inject } from '@angular/core';
import { Router, CanActivateFn } from '@angular/router';
import { of } from 'rxjs';
import { catchError, map } from 'rxjs/operators';
import { MockKycService } from '../services/kyc.service';

/**
 * Guard that ensures user has approved KYC before accessing trading features
 * Redirects to /kyc-submission if KYC is PENDING or not submitted
 *
 * The status comes from the backend (GET /kyc/me), never from localStorage,
 * so editing browser storage cannot open these screens. Like the auth guards
 * this is a usability control: the Trade API refuses orders from accounts
 * that are not ACTIVE, and only KYC approval activates an account.
 */
export const kycApprovalGuard: CanActivateFn = (route, state) => {
  const kycService = inject(MockKycService);
  const router = inject(Router);

  // Redirect to KYC submission if not approved. Returned as a UrlTree (not
  // router.navigate() + false) so the redirect can't be dropped, leaving the
  // user on a blank screen.
  const toKycForm = router.createUrlTree(['/kyc-submission'], {
    queryParams: { returnUrl: state.url }
  });

  // Already confirmed by the backend in this page session.
  if (kycService.getCurrentUserKycStatus() === 'APPROVED') {
    return true;
  }

  // Not known yet (e.g. after a reload) or not approved: ask the backend, so
  // an approval made since the last check is picked up straight away.
  return kycService.getCurrentUserKyc().pipe(
    map((kyc) => (kyc?.status === 'APPROVED' ? true : toKycForm)),
    catchError(() => of(toKycForm))
  );
};
