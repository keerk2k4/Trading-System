import * as nodemailer from "nodemailer";
import { NotificationService } from "./NotificationService";

jest.mock("nodemailer");

const USER_ID = "11111111-2222-4333-8444-555555555555";

describe("NotificationService", () => {
  const originalEnv = process.env;
  let sendMail: jest.Mock;

  beforeEach(() => {
    process.env = { ...originalEnv };
    sendMail = jest.fn().mockResolvedValue({ messageId: "1" });
    (nodemailer.createTransport as jest.Mock).mockReturnValue({ sendMail });
    jest.spyOn(console, "log").mockImplementation(() => undefined);
    jest.spyOn(console, "error").mockImplementation(() => undefined);
  });

  afterEach(() => {
    process.env = originalEnv;
    jest.restoreAllMocks();
  });

  it("skips sending when SMTP_HOST is not configured", async () => {
    delete process.env.SMTP_HOST;
    const service = new NotificationService();

    await service.sendUserRegistered(USER_ID, "alice@example.com", "alice");

    expect(nodemailer.createTransport).not.toHaveBeenCalled();
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("sends the registration email through the configured SMTP server", async () => {
    process.env.SMTP_HOST = "mailpit";
    process.env.SMTP_PORT = "1025";
    process.env.MAIL_FROM = "Trading <no-reply@trading.local>";
    const service = new NotificationService();

    await service.sendUserRegistered(USER_ID, "alice@example.com", "alice");

    expect(nodemailer.createTransport).toHaveBeenCalledWith(
      expect.objectContaining({ host: "mailpit", port: 1025, secure: false }),
    );
    expect(sendMail).toHaveBeenCalledWith(
      expect.objectContaining({
        from: "Trading <no-reply@trading.local>",
        to: "alice@example.com",
        subject: "Welcome to the Enterprise Trading Platform",
      }),
    );
  });

  it("sends KYC submitted, approved and rejected emails", async () => {
    process.env.SMTP_HOST = "mailpit";
    const service = new NotificationService();

    await service.sendKycSubmitted(USER_ID, "alice@example.com", "alice");
    await service.sendKycApproved(USER_ID, "alice@example.com", "alice");
    await service.sendKycRejected(USER_ID, "alice@example.com", "alice", "Document is unreadable");

    const subjects = sendMail.mock.calls.map(([message]) => message.subject);
    expect(subjects).toEqual([
      "KYC submitted - awaiting approval",
      "KYC approved - your trading account is active",
      "KYC not approved",
    ]);
    expect(sendMail.mock.calls[2][0].text).toContain("Reason: Document is unreadable");
  });

  it.each([
    ["ACTIVE", "Your trading account is active again", "you can sign in and place orders"],
    ["SUSPENDED", "Your trading account has been suspended", "you cannot place orders"],
    ["BLOCKED", "Your trading account has been blocked", "you can no longer sign in"],
    ["CLOSED", "Your trading account has been closed", "closed permanently"],
  ])("sends the account status email for %s with the reason", async (status, subject, effect) => {
    process.env.SMTP_HOST = "mailpit";
    const service = new NotificationService();

    const sent = await service.sendAccountStatusChanged(
      USER_ID,
      "alice@example.com",
      "alice",
      "ACC-6",
      status,
      "Chargeback dispute opened",
    );

    expect(sent).toBe(true);
    const message = sendMail.mock.calls[0][0];
    expect(message.to).toBe("alice@example.com");
    expect(message.subject).toBe(subject);
    expect(message.text).toContain("ACC-6");
    expect(message.text).toContain(effect);
    expect(message.text).toContain("Reason: Chargeback dispute opened");
  });

  it("reports an account status email the mail server refused as not sent", async () => {
    process.env.SMTP_HOST = "mailpit";
    sendMail.mockRejectedValue(new Error("connection refused"));
    const service = new NotificationService();

    await expect(
      service.sendAccountStatusChanged(USER_ID, "alice@example.com", "alice", "ACC-6", "SUSPENDED", "reason"),
    ).resolves.toBe(false);
  });

  it("sends every email as HTML with a plain-text fallback", async () => {
    process.env.SMTP_HOST = "mailpit";
    const service = new NotificationService();

    await service.sendRegistrationOtp("alice@example.com", "123456", 10);
    await service.sendPasswordResetOtp(USER_ID, "alice@example.com", "alice", "654321", 10);
    await service.sendPasswordChanged(USER_ID, "alice@example.com", "alice");
    await service.sendUserRegistered(USER_ID, "alice@example.com", "alice");
    await service.sendKycSubmitted(USER_ID, "alice@example.com", "alice");
    await service.sendKycApproved(USER_ID, "alice@example.com", "alice");
    await service.sendKycRejected(USER_ID, "alice@example.com", "alice", "Document is unreadable");
    await service.sendTradeNotification(USER_ID, "alice@example.com", "alice", "Order filled: AAPL", "Filled.");
    await service.sendAccountStatusChanged(USER_ID, "alice@example.com", "alice", "ACC-6", "BLOCKED", "Fraud check");
    await service.sendEmailChangeOtp(USER_ID, "alice.new@example.com", "alice", "246810", 10);
    await service.sendEmailChanged(USER_ID, "alice@example.com", "alice", "alice.new@example.com");

    expect(sendMail).toHaveBeenCalledTimes(11);
    for (const [message] of sendMail.mock.calls) {
      expect(message.html).toMatch(/^<!doctype html>/);
      expect(message.text).toMatch(/Enterprise Trading Platform$/);
    }
  });

  it("sends the email-change code to the new address and the notice to the old one, masking the new address", async () => {
    process.env.SMTP_HOST = "mailpit";
    const service = new NotificationService();

    await expect(service.sendEmailChangeOtp(USER_ID, "alice.new@example.com", "alice", "246810", 10)).resolves.toBe(true);
    await service.sendEmailChanged(USER_ID, "alice@example.com", "alice", "alice.new@example.com");

    const [code, notice] = sendMail.mock.calls.map(([message]) => message);
    expect(code.to).toBe("alice.new@example.com");
    expect(code.text).toContain("Your verification code is: 246810");
    expect(notice.to).toBe("alice@example.com");
    expect(notice.subject).toBe("Your email address has been changed");
    expect(notice.text).toContain("a***@example.com");
    expect(notice.text).not.toContain("alice.new@example.com");
  });

  it("keeps the passcode sentence the e2e tests search for", async () => {
    process.env.SMTP_HOST = "mailpit";
    const service = new NotificationService();

    await service.sendRegistrationOtp("alice@example.com", "123456", 10);
    await service.sendPasswordResetOtp(USER_ID, "alice@example.com", "alice", "654321", 10);

    expect(sendMail.mock.calls[0][0].text).toContain("Your verification code is: 123456");
    expect(sendMail.mock.calls[1][0].text).toContain("Your verification code is: 654321");
    expect(sendMail.mock.calls[0][0].html).toContain(">123456</div>");
  });

  it("escapes an admin's reason in the HTML part", async () => {
    process.env.SMTP_HOST = "mailpit";
    const service = new NotificationService();

    await service.sendAccountStatusChanged(
      USER_ID,
      "alice@example.com",
      "alice",
      "ACC-6",
      "SUSPENDED",
      '<a href="https://evil.example">verify here</a>',
    );

    const message = sendMail.mock.calls[0][0];
    expect(message.html).not.toContain("<a href");
    expect(message.html).toContain("&lt;a href=");
    expect(message.text).toContain('Reason: <a href="https://evil.example">verify here</a>');
  });

  it("skips legacy placeholder addresses", async () => {
    process.env.SMTP_HOST = "mailpit";
    const service = new NotificationService();

    await service.sendKycApproved(USER_ID, "alice@placeholder.local", "alice");

    expect(sendMail).not.toHaveBeenCalled();
  });

  it("never throws when the SMTP server fails", async () => {
    process.env.SMTP_HOST = "mailpit";
    sendMail.mockRejectedValue(new Error("connection refused"));
    const service = new NotificationService();

    await expect(service.sendUserRegistered(USER_ID, "alice@example.com", "alice")).resolves.toBeUndefined();
  });
});
