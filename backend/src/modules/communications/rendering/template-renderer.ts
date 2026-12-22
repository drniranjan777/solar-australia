/*
 * {{variable}} rendering for message templates (S17-A; auth contract "Message templates"). Values are
 * HTML-escaped in email bodies, and every link value must point at a configured app URL so a template
 * variable can never carry a phishing link. Pure functions: unit tested in template-renderer.spec.ts.
 */

export type TemplateVariables = Record<string, unknown>;

/** Placeholder syntax: {{name}}, {{ recipient.firstName }}. */
export const PLACEHOLDER = /\{\{\s*([A-Za-z_][A-Za-z0-9_.]*)\s*\}\}/g;

/** Raised when a link variable points outside the configured app URLs. */
export class UnsafeLinkError extends Error {
  constructor(public readonly variable: string) {
    super(`Link variable "${variable}" does not point at a configured app URL.`);
    this.name = 'UnsafeLinkError';
  }
}

export function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/** Names of the placeholders a text uses, in order of first appearance. */
export function placeholdersOf(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(PLACEHOLDER)) if (!out.includes(m[1])) out.push(m[1]);
  return out;
}

/** Looks a variable up by exact key first ("job.number"), then by dotted path through nested objects. */
export function lookupVariable(variables: TemplateVariables, name: string): unknown {
  if (Object.prototype.hasOwnProperty.call(variables, name)) return variables[name];
  let current: unknown = variables;
  for (const part of name.split('.')) {
    if (current === null || typeof current !== 'object' || !Object.prototype.hasOwnProperty.call(current, part)) return undefined;
    current = (current as Record<string, unknown>)[part];
  }
  return current;
}

function stringify(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map((v) => stringify(v)).join(', ');
  if (typeof value === 'object') return '';
  return String(value);
}

/** True for variables that carry a link: names ending in Url/Link, or values with a URL scheme. */
export function isLinkVariable(name: string, value: string): boolean {
  return /(url|link|href)$/i.test(name) || /^[a-z][a-z0-9+.-]*:\/\//i.test(value.trim());
}

/**
 * Allowed link prefixes. A link is allowed when it equals a base or continues it with "/", "?" or "#"
 * (so "https://app.example" does not admit "https://app.example.evil.test"). Bases that end in "://"
 * (app deep-link schemes) admit any link of that scheme.
 */
export class LinkPolicy {
  private readonly bases: string[];

  constructor(bases: Array<string | undefined | null>) {
    this.bases = bases
      .filter((b): b is string => !!b && b.trim().length > 0)
      .map((b) => b.trim())
      .map((b) => (b.endsWith('://') ? b : b.replace(/\/+$/, '')));
  }

  allows(link: string): boolean {
    const value = link.trim();
    if (/[\s<>"'`]/.test(value)) return false;
    return this.bases.some((base) => {
      if (base.endsWith('://')) return value.toLowerCase().startsWith(base.toLowerCase()) && value.length > base.length;
      if (value === base) return true;
      return ['/', '?', '#'].some((sep) => value.startsWith(base + sep));
    });
  }
}

export interface RenderOptions {
  /** Escape values for HTML (email HTML body). */
  html?: boolean;
  /** Link policy; when given, link variables outside it throw UnsafeLinkError. */
  links?: LinkPolicy;
  /** Render link values as <a> elements (html only). */
  linkify?: boolean;
  /** Replace a value (e.g. redaction). Receives the variable name and the raw string. */
  transform?: (name: string, value: string) => string;
}

/** Renders {{variables}} in a template text. Unknown variables render as empty text. */
export function renderTemplate(text: string, variables: TemplateVariables, options: RenderOptions = {}): string {
  const literal = (s: string) => (options.html ? escapeHtml(s) : s);
  let out = '';
  let last = 0;
  for (const m of text.matchAll(PLACEHOLDER)) {
    out += literal(text.slice(last, m.index));
    last = (m.index ?? 0) + m[0].length;
    const name = m[1];
    let value = stringify(lookupVariable(variables, name));
    const link = value !== '' && isLinkVariable(name, value);
    if (link && options.links && !options.links.allows(value)) throw new UnsafeLinkError(name);
    if (options.transform) value = options.transform(name, value);
    if (options.html) {
      out += link && options.linkify ? `<a href="${escapeHtml(value)}" style="color:#006e61;font-weight:700">${escapeHtml(value)}</a>` : escapeHtml(value);
    } else {
      out += value;
    }
  }
  out += literal(text.slice(last));
  return out;
}

/** Checks every link variable used by the given texts against the policy (throws UnsafeLinkError). */
export function assertSafeLinks(texts: Array<string | null | undefined>, variables: TemplateVariables, links: LinkPolicy): void {
  for (const text of texts) {
    if (!text) continue;
    for (const name of placeholdersOf(text)) {
      const value = stringify(lookupVariable(variables, name));
      if (value !== '' && isLinkVariable(name, value) && !links.allows(value)) throw new UnsafeLinkError(name);
    }
  }
}

/** The first link value used by a text (the email call-to-action target). */
export function firstLink(texts: Array<string | null | undefined>, variables: TemplateVariables): string | null {
  for (const text of texts) {
    if (!text) continue;
    for (const name of placeholdersOf(text)) {
      const value = stringify(lookupVariable(variables, name));
      if (value !== '' && isLinkVariable(name, value)) return value;
    }
  }
  return null;
}

/** Link variables supplied to the message, used for the call to action when the body does not use one. */
export function linkVariables(variables: TemplateVariables): string[] {
  return Object.entries(variables)
    .filter(([name, v]) => typeof v === 'string' && v !== '' && isLinkVariable(name, v))
    .map(([, v]) => v as string);
}

/** Variables whose values are personal or secret; replaced with "•••" in logged subjects. */
const PERSONAL = /(name|email|mobile|phone|address|street|suburb|postcode|code|otp|token|password|secret|url|link|href|signer|customer|recipient|location)/i;
const NOT_PERSONAL = /^(company(name)?|companyName|tradingName|templateName|planName|roleNames|taskName|productName|jobTypeName)$/i;

/** Redaction transform for subjects stored in the delivery log (no personal data, codes or links). */
export function redactPersonal(name: string, value: string): string {
  const leaf = name.split('.').pop() ?? name;
  if (NOT_PERSONAL.test(leaf) || NOT_PERSONAL.test(name.replace(/\./g, ''))) return value;
  return PERSONAL.test(name) ? '•••' : value;
}

export interface EmailContent {
  subject: string;
  text: string;
  html: string;
}

/**
 * Renders the email subject, plain-text body and HTML body. The template body is plain text; HTML is
 * produced by escaping it, turning blank-line separated blocks into paragraphs and adding the
 * call-to-action button when the version has a CTA label and the message carries an allowed link.
 */
export function renderEmail(
  version: { title: string; body: string; ctaLabel?: string | null },
  variables: TemplateVariables,
  links: LinkPolicy,
  footer: string,
): EmailContent {
  assertSafeLinks([version.title, version.body], variables, links);
  const subject = renderTemplate(version.title, variables, { links }).replace(/[\r\n]+/g, ' ').trim();
  const text = renderTemplate(version.body, variables, { links });
  const htmlBody = renderTemplate(version.body, variables, { html: true, links, linkify: true });
  const cta = version.ctaLabel ? (firstLink([version.body], variables) ?? linkVariables(variables).find((l) => links.allows(l)) ?? null) : null;
  if (cta && !links.allows(cta)) throw new UnsafeLinkError('cta');

  const paragraphs = htmlBody
    .split(/\r?\n\s*\r?\n/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => `<p style="margin:0 0 16px;font-size:15px;line-height:1.55;color:#112f39">${p.replace(/\r?\n/g, '<br>')}</p>`)
    .join('\n');
  const button = cta
    ? `<p style="margin:24px 0"><a href="${escapeHtml(cta)}" style="display:inline-block;background:#006e61;color:#ffffff;font-weight:700;font-size:14px;text-decoration:none;padding:12px 20px;border-radius:9px">${escapeHtml(version.ctaLabel ?? '')}</a></p>`
    : '';
  const html = [
    '<!doctype html>',
    '<html lang="en-AU"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">',
    `<title>${escapeHtml(subject)}</title></head>`,
    '<body style="margin:0;padding:0;background:#f2f6f7;font-family:Inter,Arial,sans-serif">',
    '<div style="max-width:560px;margin:0 auto;padding:32px 24px">',
    '<div style="background:#ffffff;border:1px solid #dfe7e9;border-radius:15px;padding:28px">',
    paragraphs,
    button,
    '</div>',
    `<p style="margin:18px 4px 0;font-size:12px;line-height:1.5;color:#59707a">${escapeHtml(footer)}</p>`,
    '</div></body></html>',
  ]
    .filter(Boolean)
    .join('\n');
  const textWithCta = cta && !text.includes(cta) ? `${text}\n\n${version.ctaLabel}: ${cta}` : text;
  return { subject, text: `${textWithCta}\n\n${footer}`, html };
}
