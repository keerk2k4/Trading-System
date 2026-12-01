/**
 * The one layout every notification email uses. Each email describes its
 * content; renderEmail turns that into both parts of a multipart message:
 * an HTML part for mail apps and a plain-text part for everything else.
 *
 * - HTML is table-based with inline styles only: Gmail and Outlook drop
 *   <style> blocks and modern CSS layout. No images, so nothing is blocked.
 * - Every value is HTML-escaped. Content can come from people (an admin's
 *   reason, a username), and must never become markup in someone's inbox.
 * - The plain-text part keeps the wording the e2e tests search for, e.g.
 *   "Your verification code is: 123456".
 */

export type EmailTone = "neutral" | "positive" | "warning" | "negative";

export interface EmailContent {
  /** Shown by mail apps next to the subject in the inbox list; HTML only. */
  preview: string;
  /** "Hello alice," */
  greeting: string;
  /** The large title in the HTML card. The subject already says it, so the text part leaves it out. */
  heading: string;
  /** A coloured pill above the heading, e.g. "Approved". */
  badge?: { label: string; tone: EmailTone };
  paragraphs: string[];
  /** A one-time passcode, set large; text part: "<label> is: <value>". */
  code?: { label: string; value: string };
  /** A highlighted box, e.g. the reason; text part: "<label>: <text>". */
  callout?: { label?: string; text: string; tone: EmailTone };
  /** Paragraphs after the code or callout. */
  closing?: string[];
  /** Small print: why the customer got this email. */
  note?: string;
}

export interface RenderedEmail {
  text: string;
  html: string;
}

const BRAND = "Enterprise Trading Platform";

const COLOURS = {
  page: "#f3f4f6",
  card: "#ffffff",
  border: "#e5e7eb",
  header: "#0f172a",
  text: "#1f2937",
  muted: "#6b7280",
};

const TONES: Record<EmailTone, { background: string; border: string; text: string }> = {
  neutral: { background: "#eff6ff", border: "#bfdbfe", text: "#1d4ed8" },
  positive: { background: "#ecfdf5", border: "#a7f3d0", text: "#047857" },
  warning: { background: "#fffbeb", border: "#fde68a", text: "#b45309" },
  negative: { background: "#fef2f2", border: "#fecaca", text: "#b91c1c" },
};

const FONT = "-apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";
const MONO = "'SFMono-Regular', Consolas, 'Liberation Mono', Menlo, monospace";

export function renderEmail(content: EmailContent): RenderedEmail {
  return { text: renderText(content), html: renderHtml(content) };
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function renderText(content: EmailContent): string {
  const blocks = [content.greeting, ...content.paragraphs];
  if (content.code) {
    blocks.push(`${content.code.label} is: ${content.code.value}`);
  }
  if (content.callout) {
    const { label, text } = content.callout;
    blocks.push(label ? `${label}: ${text}` : text);
  }
  blocks.push(...(content.closing ?? []));
  if (content.note) {
    blocks.push(content.note);
  }
  blocks.push(BRAND);
  return blocks.join("\n\n");
}

// Escaped, with the sender's line breaks kept.
function inline(value: string): string {
  return escapeHtml(value).replace(/\r?\n/g, "<br>");
}

function paragraph(value: string): string {
  return `<p style="margin:0 0 16px;font-size:15px;line-height:24px;color:${COLOURS.text};">${inline(value)}</p>`;
}

function badge({ label, tone }: { label: string; tone: EmailTone }): string {
  const t = TONES[tone];
  return (
    `<span style="display:inline-block;margin:0 0 12px;padding:4px 12px;border-radius:999px;` +
    `background:${t.background};border:1px solid ${t.border};color:${t.text};` +
    `font-size:12px;font-weight:600;letter-spacing:0.4px;text-transform:uppercase;">${inline(label)}</span>`
  );
}

function codeBox({ label, value }: { label: string; value: string }): string {
  return (
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:8px 0 24px;">` +
    `<tr><td align="center" style="padding:20px;background:${COLOURS.page};border:1px dashed #9ca3af;border-radius:8px;">` +
    `<div style="font-size:13px;color:${COLOURS.muted};margin:0 0 8px;">${inline(label)}</div>` +
    `<div style="font-family:${MONO};font-size:32px;font-weight:700;letter-spacing:8px;color:${COLOURS.header};">` +
    `${inline(value)}</div>` +
    `</td></tr></table>`
  );
}

function calloutBox({ label, text, tone }: { label?: string; text: string; tone: EmailTone }): string {
  const t = TONES[tone];
  const title = label
    ? `<div style="font-size:12px;font-weight:600;letter-spacing:0.4px;text-transform:uppercase;color:${t.text};margin:0 0 4px;">${inline(label)}</div>`
    : "";
  return (
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:8px 0 24px;">` +
    `<tr><td style="padding:16px;background:${t.background};border-left:4px solid ${t.text};border-radius:4px;">` +
    title +
    `<div style="font-size:15px;line-height:22px;color:${COLOURS.text};">${inline(text)}</div>` +
    `</td></tr></table>`
  );
}

function renderHtml(content: EmailContent): string {
  const body = [
    content.badge ? badge(content.badge) : "",
    `<h1 style="margin:0 0 20px;font-size:22px;line-height:30px;font-weight:700;color:${COLOURS.header};">${inline(content.heading)}</h1>`,
    paragraph(content.greeting),
    ...content.paragraphs.map(paragraph),
    content.code ? codeBox(content.code) : "",
    content.callout ? calloutBox(content.callout) : "",
    ...(content.closing ?? []).map(paragraph),
  ].join("");

  const note = content.note
    ? `<p style="margin:0 0 8px;font-size:12px;line-height:18px;color:${COLOURS.muted};">${inline(content.note)}</p>`
    : "";

  return (
    `<!doctype html><html lang="en"><head><meta charset="utf-8">` +
    `<meta name="viewport" content="width=device-width,initial-scale=1">` +
    `<meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light">` +
    `<title>${inline(content.heading)}</title></head>` +
    `<body style="margin:0;padding:0;background:${COLOURS.page};font-family:${FONT};">` +
    // Inbox preview text, hidden in the email itself.
    `<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${inline(content.preview)}</div>` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${COLOURS.page};">` +
    `<tr><td align="center" style="padding:32px 16px;">` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;">` +
    `<tr><td style="padding:20px 32px;background:${COLOURS.header};border-radius:8px 8px 0 0;">` +
    `<span style="font-size:16px;font-weight:700;color:#ffffff;letter-spacing:0.2px;">${BRAND}</span>` +
    `</td></tr>` +
    `<tr><td style="padding:32px;background:${COLOURS.card};border:1px solid ${COLOURS.border};border-top:0;border-radius:0 0 8px 8px;font-family:${FONT};">` +
    body +
    `</td></tr>` +
    `<tr><td style="padding:20px 32px 0;font-family:${FONT};">` +
    note +
    `<p style="margin:0;font-size:12px;line-height:18px;color:${COLOURS.muted};">${BRAND}</p>` +
    `</td></tr>` +
    `</table></td></tr></table></body></html>`
  );
}
