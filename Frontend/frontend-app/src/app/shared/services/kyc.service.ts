import { Injectable, signal, inject } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { KycSubmission, KycStatus } from '../models/kyc.models';
import { Observable, of, throwError } from 'rxjs';
import { catchError, map, switchMap, tap } from 'rxjs/operators';
import { MockAuthService } from './auth.service';
import { CreateKycRequest, KycResponse, KYCService } from '../../../generated/auth-client';

@Injectable({
  providedIn: 'root'
})
export class MockKycService {
  // Memory only, filled from the backend (GET /kyc/me, or the response to a
  // submission). It is never read from localStorage: the old `kyc_status`
  // entry was client-writable, so setting it to APPROVED in DevTools opened
  // the trading screens. Empty after a reload until kycApprovalGuard asks.
  private kycStatus = signal<KycStatus | null>(null);
  // Whose status kycStatus holds, so a sign-in as someone else in the same
  // tab never inherits the previous user's status.
  private kycStatusOwner: string | null = null;
  // Generated from contracts/auth-api.yaml; every /kyc operation is secured,
  // so it attaches the bearer token (as does authTokenInterceptor).
  private kycApi = inject(KYCService);
  private authService = inject(MockAuthService);

  // Submits KYC once, then uses PUT /kyc for subsequent edits.
  submitKyc(userId: string, data: any): Observable<KycSubmission> {
    if (!this.authService.getToken()) {
      return throwError(() => ({ errorCode: 'AUTH-401', message: 'Sign in first' }));
    }

    const payload: CreateKycRequest = {
      dateOfBirth: data.dateOfBirth,
      documentType: data.documentType,
      documentNumber: data.documentNumber,
    };

    return this.kycApi.getMyKyc().pipe(
      switchMap(() => this.kycApi.updateMyKyc(payload)),
      catchError((err: HttpErrorResponse) => {
        if (err.status === 404) {
          return this.kycApi.submitKyc(payload);
        }
        return throwError(() => err);
      }),
      map((response) => this.toKycSubmission(response)),
      tap((kyc) => this.setStatus(kyc.status)),
      catchError((err: HttpErrorResponse) =>
        throwError(() => err.error ?? { errorCode: 'AUTH-500', message: 'Unexpected error' })
      )
    );
  }

  // Get KYC status for current user from backend.
  getKycStatus(userId: string): Observable<KycSubmission | null> {
    return this.kycApi.getMyKyc().pipe(
      map((response) => this.toKycSubmission(response)),
      tap((kyc) => this.setStatus(kyc.status)),
      catchError((err: HttpErrorResponse) => {
        if (err.status === 404) {
          this.setStatus(null);
          return of(null);
        }
        return throwError(() => err.error ?? { errorCode: 'AUTH-500', message: 'Unexpected error' });
      })
    );
  }

  getCurrentUserKyc(): Observable<KycSubmission | null> {
    const currentUser = this.authService.getCurrentUser();
    if (!currentUser) {
      return of(null);
    }

    return this.getKycStatus(currentUser.id);
  }

  // Get all pending KYC submissions (admin only)
  getPendingKycSubmissions(): Observable<KycSubmission[]> {
    return this.kycApi.getPendingKyc().pipe(
      map((rows) => rows.map((row) => this.toKycSubmission(row))),
      catchError((err: HttpErrorResponse) =>
        throwError(() => err.error ?? { errorCode: 'AUTH-500', message: 'Unexpected error' })
      )
    );
  }

  // Review/approve KYC (admin only)
  reviewKyc(userId: string, approved: boolean, reason?: string): Observable<KycSubmission> {
    return this.kycApi
      .reviewKyc({
        userId,
        status: approved ? 'APPROVED' : 'REJECTED',
        rejectionReason: approved ? undefined : reason,
      })
      .pipe(
        map((row) => this.toKycSubmission(row)),
        catchError((err: HttpErrorResponse) =>
          throwError(() => err.error ?? { errorCode: 'AUTH-500', message: 'Unexpected error' })
        )
      );
  }

  // Get current KYC status signal.
  getKycStatusSignal() {
    return this.kycStatus.asReadonly();
  }

  // Last status the backend reported for the signed-in user, or null when it
  // has not been fetched yet in this page session (or belongs to someone else).
  getCurrentUserKycStatus(): KycStatus | null {
    if (this.kycStatusOwner !== (this.authService.getCurrentUser()?.id ?? null)) {
      return null;
    }
    return this.kycStatus();
  }

  private setStatus(status: KycStatus | null): void {
    this.kycStatusOwner = this.authService.getCurrentUser()?.id ?? null;
    this.kycStatus.set(status);
  }

  // Contract KycResponse (numeric id, ISO date strings, nullable review
  // fields) -> the UI's KycSubmission view model.
  private toKycSubmission(response: KycResponse): KycSubmission {
    return {
      id: String(response.id),
      userId: response.userId,
      dateOfBirth: response.dateOfBirth,
      documentType: response.documentType,
      documentNumber: response.documentNumber,
      status: response.status,
      submittedAt: new Date(response.submittedAt),
      reviewedAt: response.reviewedAt ? new Date(response.reviewedAt) : undefined,
      reviewedBy: response.reviewedBy ?? undefined,
      rejectionReason: response.rejectionReason ?? undefined,
    };
  }
}
