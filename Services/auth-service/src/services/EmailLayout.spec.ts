import { EmailContent, escapeHtml, renderEmail } from "./EmailLayout";

describe("EmailLayout", () => {
  const content: EmailContent = {
    preview: "Your code is 123456",
    greeting: "Hello alice,",
    heading: "Reset your password",
    badge: { label: "Suspended", tone: "warning" },
    paragraphs: ["We received a request."],
    code: { label: "Your verification code", value: "123456" },
    callout: { label: "Reason", text: "Chargeback dispute", tone: "warning" },
    closing: ["It expires in 10 minutes."],
    note: "You receive these emails because of your settings.",
  };

  describe("text part", () => {
    it("keeps the wording people and the e2e tests read, in order", () => {
      const { text } = renderEmail(content);

      expect(text).toBe(
        [
          "Hello alice,",
          "We received a request.",
          "Your verification code is: 123456",
          "Reason: Chargeback dispute",
          "It expires in 10 minutes.",
          "You receive these emails because of your settings.",
          "Enterprise Trading Platform",
        ].join("\n\n"),
      );
    });

    it("writes a callout without a label as plain text", () => {
      const { text } = renderEmail({
        ...content,
        code: undefined,
        callout: { text: "Contact support immediately.", tone: "warning" },
      });

      expect(text).toContain("\n\nContact support immediately.\n\n");
    });
  });

  describe("HTML part", () => {
    it("is a complete document with the heading, badge, code, callout and note", () => {
      const { html } = renderEmail(content);

      expect(html.startsWith("<!doctype html>")).toBe(true);
      expect(html).toContain("Reset your password</h1>");
      expect(html).toContain(">Suspended</span>");
      expect(html).toContain(">123456</div>");
      expect(html).toContain(">Chargeback dispute</div>");
      expect(html).toContain("You receive these emails because of your settings.");
      expect(html).toContain("Your code is 123456");
    });

    it("leaves out the parts an email does not have", () => {
      const { html } = renderEmail({
        preview: "Hi",
        greeting: "Hello,",
        heading: "Welcome",
        paragraphs: ["Registered."],
      });

      expect(html).not.toContain("letter-spacing:8px");
      expect(html).not.toContain("border-left:4px");
      expect(html).not.toContain("border-radius:999px");
    });

    it("uses no <style> block or external resources, which mail apps drop", () => {
      const { html } = renderEmail(content);

      expect(html).not.toMatch(/<style|<link|<script|<img|src=|url\(/i);
    });

    it("escapes everything it is given, so content never becomes markup", () => {
      const hostile = '<script>alert("x")</script><a href="https://evil.example">click</a>';
      const { html } = renderEmail({
        preview: hostile,
        greeting: `Hello ${hostile},`,
        heading: hostile,
        badge: { label: hostile, tone: "negative" },
        paragraphs: [hostile],
        code: { label: hostile, value: hostile },
        callout: { label: hostile, text: hostile, tone: "negative" },
        closing: [hostile],
        note: hostile,
      });

      expect(html).not.toContain("<script>");
      expect(html).not.toContain("<a href");
      expect(html).toContain("&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;");
    });

    it("keeps the sender's line breaks", () => {
      const { html } = renderEmail({ ...content, paragraphs: ["Line one\nLine two"] });

      expect(html).toContain("Line one<br>Line two");
    });
  });

  it("escapeHtml escapes the five HTML special characters", () => {
    expect(escapeHtml(`&<>"'`)).toBe("&amp;&lt;&gt;&quot;&#39;");
  });
});
