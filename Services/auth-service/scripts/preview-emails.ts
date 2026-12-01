/**
 * Writes every notification email to email-previews/ so the design can be
 * checked in a browser, with no mail server:
 *
 *   npm run preview:emails
 *
 * Drives the real NotificationService with sample data, so the previews are
 * exactly what customers receive. Nothing is sent: the SMTP transport is
 * swapped for one that keeps each message. email-previews/ is git-ignored.
 */
import "reflect-metadata";
import { mkdirSync, writeFileSync } from "fs";
import { join, resolve } from "path";
import { NotificationService } from "../src/services/NotificationService";

interface Captured {
  subject: string;
  text: string;
  html: string;
}

const USER_ID = "00000000-0000-4000-8000-000000000000";
const EMAIL = "alice@example.com";
const NAME = "alice";

async function main(): Promise<void> {
  // A non-empty SMTP_HOST makes the service build its pipeline and skip the
  // dev-only "print the OTP" shortcut; the transport is replaced below.
  process.env.SMTP_HOST = "preview";
  process.env.NODE_ENV = "production";

  const captured: Captured[] = [];
  const service = new NotificationService();
  (service as unknown as { transporter: unknown }).transporter = {
    sendMail: async (message: Captured) => {
      captured.push(message);
      return { messageId: String(captured.length) };
    },
  };

  const samples: [string, () => Promise<unknown>][] = [
    ["registration-otp", () => service.sendRegistrationOtp(EMAIL, "482913", 10)],
    ["password-reset-otp", () => service.sendPasswordResetOtp(USER_ID, EMAIL, NAME, "730145", 10)],
    ["password-changed", () => service.sendPasswordChanged(USER_ID, EMAIL, NAME)],
    ["email-change-otp", () => service.sendEmailChangeOtp(USER_ID, "alice.new@example.com", NAME, "246810", 10)],
    ["email-changed", () => service.sendEmailChanged(USER_ID, EMAIL, NAME, "alice.new@example.com")],
    ["welcome", () => service.sendUserRegistered(USER_ID, EMAIL, NAME)],
    ["kyc-submitted", () => service.sendKycSubmitted(USER_ID, EMAIL, NAME)],
    ["kyc-approved", () => service.sendKycApproved(USER_ID, EMAIL, NAME)],
    ["kyc-rejected", () => service.sendKycRejected(USER_ID, EMAIL, NAME, "The document photo is unreadable.")],
    [
      "trade-order-filled",
      () =>
        service.sendTradeNotification(
          USER_ID,
          EMAIL,
          NAME,
          "Order filled: AAPL",
          "Your order for 5 AAPL (BUY) has been filled at 190.00.",
        ),
    ],
    ...(["ACTIVE", "SUSPENDED", "BLOCKED", "CLOSED"] as const).map(
      (status): [string, () => Promise<unknown>] => [
        `account-${status.toLowerCase()}`,
        () =>
          service.sendAccountStatusChanged(
            USER_ID,
            EMAIL,
            NAME,
            "ACC-100006",
            status,
            "Chargeback dispute opened by the card issuer.",
          ),
      ],
    ),
  ];

  const out = resolve(__dirname, "..", "email-previews");
  mkdirSync(out, { recursive: true });

  const links: string[] = [];
  for (const [name, send] of samples) {
    const before = captured.length;
    await send();
    const message = captured[before];
    if (!message) {
      throw new Error(`${name}: no email was produced`);
    }
    writeFileSync(join(out, `${name}.html`), message.html);
    writeFileSync(join(out, `${name}.txt`), `Subject: ${message.subject}\n\n${message.text}\n`);
    links.push(
      `<li><a href="${name}.html">${name}</a> <small>(<a href="${name}.txt">text</a>)</small> ` +
        `<span>${message.subject.replace(/</g, "&lt;")}</span></li>`,
    );
  }

  writeFileSync(
    join(out, "index.html"),
    "<!doctype html><meta charset=utf-8><title>Email previews</title>" +
      "<style>body{font:15px system-ui,sans-serif;max-width:720px;margin:40px auto;padding:0 16px}" +
      "li{margin:8px 0}span{color:#6b7280;margin-left:8px}</style>" +
      `<h1>Email previews</h1><ul>${links.join("")}</ul>`,
  );

  console.log(`Wrote ${samples.length} emails to ${out}`);
  console.log(`Open ${join(out, "index.html")}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
