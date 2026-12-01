import { Injectable } from "@nestjs/common";
import * as nodemailer from "nodemailer";
import { Transporter } from "nodemailer";
import { EmailTone, renderEmail } from "./EmailLayout";
import { maskEmail } from "../admin/masking";
import { optionalEnv, requireBooleanEnv, requireEnv, requireIntEnv } from "../config/env.js";

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
}

// What each status an admin can set means for the customer (trade-admin-api.yaml).
const ACCOUNT_STATUS_WORDING: Record<string, { subject: string; badge: string; tone: EmailTone; effect: string }> = {
  ACTIVE: {
    subject: "Your trading account is active again",
    badge: "Active",
    tone: "positive",
    effect: "It is active again: you can sign in and place orders.",
  },
  SUSPENDED: {
    subject: "Your trading account has been suspended",
    badge: "Suspended",
    tone: "warning",
    effect: "It is suspended: you can still sign in and view your account, but you cannot place orders.",
  },
  BLOCKED: {
    subject: "Your trading account has been blocked",
    badge: "Blocked",
    tone: "negative",
    effect: "It is blocked: you can no longer sign in or place orders.",
  },
  CLOSED: {
    subject: "Your trading account has been closed",
    badge: "Closed",
    tone: "negative",
    effect: "It has been closed permanently: you can no longer sign in or place orders.",
  },
};

/**
 * Sends user-facing email notifications over SMTP.
 *
 * - Configured from env: SMTP_HOST, SMTP_PORT, SMTP_SECURE ("true" or
 *   "false"), SMTP_USER / SMTP_PASS (optional), MAIL_FROM.
 * - When SMTP_HOST is unset, sending is disabled and each notification is
 *   skipped with a log line, so local runs and tests need no mail server.
 * - Every public method is best-effort: it never throws. A mail outage must
 *   not fail registration or KYC, so callers fire and forget.
 * - Never log the recipient address or message body; the address is PII.
 *   Log the user id only.
 * - Every email is HTML plus a plain-text fallback, from the one layout in
 *   EmailLayout.ts. Preview them all with `npm run preview:emails`.
 */
@Injectable()
export class NotificationService {
  private readonly from = optionalEnv("MAIL_FROM");
  private transporter: Transporter | null = null;

  constructor() {
    const host = optionalEnv("SMTP_HOST");
    if (!host) {
      return;
    }

    const user = optionalEnv("SMTP_USER");
    const pass = optionalEnv("SMTP_PASS");
    if (!this.from) {
      throw new Error("MAIL_FROM is required when SMTP_HOST is configured.");
    }

    this.transporter = nodemailer.createTransport({
      host,
      port: requireIntEnv("SMTP_PORT"),
      secure: requireBooleanEnv("SMTP_SECURE"),
      auth: user ? { user, pass } : undefined,
    });
  }

  /**
   * Emails a registration one-time passcode. Unlike the other notifications
   * the caller needs to know the outcome, so this returns whether it was sent.
   *
   * Local development only: with no SMTP_HOST and NODE_ENV !== "production",
   * the code is printed to the console instead so the flow can be tested
   * without a mail server. In production a missing SMTP_HOST is a failure.
   */
  async sendRegistrationOtp(email: string, otp: string, expiresInMinutes: number): Promise<boolean> {
    if (this.printOtpInDev(email, "Registration", otp)) {
      return true;
    }

    // There is no user id before registration; "registration" stands in for it in logs.
    return this.send("registration", {
      to: email,
      subject: "Your Enterprise Trading Platform verification code",
      ...renderEmail({
        preview: `Your verification code is ${otp}. It expires in ${expiresInMinutes} minutes.`,
        greeting: "Hello,",
        heading: "Verify your email address",
        paragraphs: ["Enter this code on the registration page to verify your email address."],
        code: { label: "Your verification code", value: otp },
        closing: [
          `It expires in ${expiresInMinutes} minutes.`,
          "If you did not try to create an account, you can ignore this email.",
        ],
      }),
    });
  }

  // Same delivery rules as sendRegistrationOtp, sent to the address on file.
  async sendPasswordResetOtp(
    userId: string,
    email: string,
    username: string,
    otp: string,
    expiresInMinutes: number,
  ): Promise<boolean> {
    if (this.printOtpInDev(email, `Password reset (user ${userId})`, otp)) {
      return true;
    }

    return this.send(userId, {
      to: email,
      subject: "Your Enterprise Trading Platform password reset code",
      ...renderEmail({
        preview: `Your password reset code is ${otp}. It expires in ${expiresInMinutes} minutes.`,
        greeting: `Hello ${username},`,
        heading: "Reset your password",
        paragraphs: [
          "We received a request to reset the password for your account. " +
            "Enter this code on the password reset page to choose a new password.",
        ],
        code: { label: "Your verification code", value: otp },
        closing: [
          `It expires in ${expiresInMinutes} minutes.`,
          "If you did not request a password reset, you can ignore this email; your password will not change.",
        ],
      }),
    });
  }

  async sendPasswordChanged(userId: string, email: string, username: string): Promise<void> {
    await this.send(userId, {
      to: email,
      subject: "Your password has been changed",
      ...renderEmail({
        preview: "The password for your account was just changed.",
        greeting: `Hello ${username},`,
        heading: "Your password has been changed",
        paragraphs: ["The password for your account was just changed and all existing sessions were signed out."],
        callout: { text: "If you did not make this change, contact support immediately.", tone: "warning" },
      }),
    });
  }

  // Same delivery rules as sendRegistrationOtp. Sent to the NEW address, so
  // the code proves the user can read it before the account switches over.
  async sendEmailChangeOtp(
    userId: string,
    newEmail: string,
    username: string,
    otp: string,
    expiresInMinutes: number,
  ): Promise<boolean> {
    if (this.printOtpInDev(newEmail, `Email change (user ${userId})`, otp)) {
      return true;
    }

    return this.send(userId, {
      to: newEmail,
      subject: "Confirm your new Enterprise Trading Platform email address",
      ...renderEmail({
        preview: `Your verification code is ${otp}. It expires in ${expiresInMinutes} minutes.`,
        greeting: `Hello ${username},`,
        heading: "Confirm your new email address",
        paragraphs: ["Enter this code in Settings to make this the email address for your account."],
        code: { label: "Your verification code", value: otp },
        closing: [
          `It expires in ${expiresInMinutes} minutes.`,
          "If you did not ask to use this address, you can ignore this email; nothing will change.",
        ],
      }),
    });
  }

  // Sent to the OLD address once the change is made, so the owner learns of
  // a change they did not make even though new mail now goes elsewhere.
  async sendEmailChanged(userId: string, oldEmail: string, username: string, newEmail: string): Promise<void> {
    await this.send(userId, {
      to: oldEmail,
      subject: "Your email address has been changed",
      ...renderEmail({
        preview: "The email address for your account was just changed.",
        greeting: `Hello ${username},`,
        heading: "Your email address has been changed",
        paragraphs: [
          // Masked: enough for the owner to recognise it, without spelling
          // the new address out in what may be someone else's inbox.
          `The email address for your account was just changed to ${maskEmail(newEmail)}. ` +
            "Notifications will now go to that address instead of this one.",
        ],
        callout: { text: "If you did not make this change, contact support immediately.", tone: "warning" },
      }),
    });
  }

  async sendUserRegistered(userId: string, email: string, username: string): Promise<void> {
    await this.send(userId, {
      to: email,
      subject: "Welcome to the Enterprise Trading Platform",
      ...renderEmail({
        preview: "Your account is ready. Next step: submit your KYC details.",
        greeting: `Hello ${username},`,
        heading: "Welcome to the Enterprise Trading Platform",
        paragraphs: ["Your account has been registered successfully."],
        callout: {
          label: "Next step",
          text: "Sign in and submit your KYC details. Trading is enabled once an administrator approves your KYC.",
          tone: "neutral",
        },
      }),
    });
  }

  async sendKycSubmitted(userId: string, email: string, username: string): Promise<void> {
    await this.send(userId, {
      to: email,
      subject: "KYC submitted - awaiting approval",
      ...renderEmail({
        preview: "We have received your KYC details.",
        greeting: `Hello ${username},`,
        heading: "We have received your KYC details",
        badge: { label: "Awaiting review", tone: "warning" },
        paragraphs: [
          "They are now waiting for review by an administrator.",
          "We will email you again as soon as a decision has been made.",
        ],
      }),
    });
  }

  async sendKycApproved(userId: string, email: string, username: string): Promise<void> {
    await this.send(userId, {
      to: email,
      subject: "KYC approved - your trading account is active",
      ...renderEmail({
        preview: "Your KYC has been approved. You can start placing orders.",
        greeting: `Hello ${username},`,
        heading: "Your trading account is active",
        badge: { label: "Approved", tone: "positive" },
        paragraphs: [
          "Your KYC has been approved and your trading account is now active.",
          "You can sign in and start placing orders.",
        ],
      }),
    });
  }

  async sendKycRejected(userId: string, email: string, username: string, reason: string | null): Promise<void> {
    await this.send(userId, {
      to: email,
      subject: "KYC not approved",
      ...renderEmail({
        preview: "Your KYC submission was not approved.",
        greeting: `Hello ${username},`,
        heading: "Your KYC was not approved",
        badge: { label: "Not approved", tone: "negative" },
        paragraphs: ["Unfortunately your KYC submission was not approved."],
        callout: reason ? { label: "Reason", text: reason, tone: "negative" } : undefined,
        closing: ["Please contact support if you have any questions."],
      }),
    });
  }

  /**
   * Emails a trade notification (order filled/rejected/cancelled, price alert)
   * written by order-service, for a customer whose alert channel includes
   * email. Returns whether the SMTP server accepted it, so order-service can
   * record SENT or FAILED.
   */
  async sendTradeNotification(
    userId: string,
    email: string,
    username: string,
    subject: string,
    message: string,
  ): Promise<boolean> {
    return this.send(userId, {
      to: email,
      subject,
      ...renderEmail({
        preview: message,
        greeting: `Hello ${username},`,
        heading: subject,
        paragraphs: [message],
        note:
          'You receive these emails because your alerts are set to "In app and email". ' +
          "You can change this in Settings.",
      }),
    });
  }

  /**
   * Tells the customer an admin changed their trading account's status, and
   * why. Sent whatever the customer's alert settings are: it is an account
   * notice, not a trade alert. Returns whether the SMTP server accepted it.
   */
  async sendAccountStatusChanged(
    userId: string,
    email: string,
    username: string,
    accountNumber: string,
    toStatus: string,
    reason: string,
  ): Promise<boolean> {
    const { subject, badge, tone, effect } = ACCOUNT_STATUS_WORDING[toStatus] ?? {
      subject: "Your trading account status has changed",
      badge: toStatus,
      tone: "neutral",
      effect: `Its status is now ${toStatus}.`,
    };
    return this.send(userId, {
      to: email,
      subject,
      ...renderEmail({
        preview: `${effect} Reason: ${reason}`,
        greeting: `Hello ${username},`,
        heading: subject,
        badge: { label: badge, tone },
        paragraphs: [`An administrator has changed the status of your trading account ${accountNumber}.`, effect],
        callout: { label: "Reason", text: reason, tone },
        closing: ["Please contact support if you have any questions."],
      }),
    });
  }

  // Local development without a mail server: print the code instead of sending it.
  private printOtpInDev(email: string, label: string, otp: string): boolean {
    if (this.transporter || process.env.NODE_ENV === "production" || !this.hasDeliverableAddress(email)) {
      return false;
    }
    console.warn(`[DEV ONLY] SMTP_HOST not configured. ${label} OTP: ${otp}`);
    return true;
  }

  // Resolves true only when the SMTP server accepted the message.
  private async send(userId: string, message: MailMessage): Promise<boolean> {
    if (!this.hasDeliverableAddress(message.to)) {
      console.log(`Notification skipped for user ${userId}: no deliverable email address`);
      return false;
    }

    if (!this.transporter) {
      console.log(`Notification skipped for user ${userId}: SMTP_HOST not configured ("${message.subject}")`);
      return false;
    }

    try {
      await this.transporter.sendMail({ from: requireEnv("MAIL_FROM"), ...message });
      console.log(`Notification sent to user ${userId}: "${message.subject}"`);
      return true;
    } catch (error) {
      console.error(`Notification failed for user ${userId}: "${message.subject}"`, (error as Error)?.message);
      return false;
    }
  }

  // Users registered before email capture carry a `<username>@placeholder.local`
  // address, which is not a real mailbox.
  private hasDeliverableAddress(email: string | null | undefined): email is string {
    return !!email && email.includes("@") && !email.toLowerCase().endsWith("@placeholder.local");
  }
}
