import type { PrivacyConfig } from "../types.js";

export const MAX_MESSAGE_LENGTH = 2048;
export const MAX_STACK_LENGTH = 8192;
export const MAX_URL_LENGTH = 512;

const EMAIL_RE = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;
const BEARER_RE = /\b(bearer)\s+[A-Za-z0-9._\-+/=]+/gi;
const JWT_RE = /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g;
const KV_SECRET_RE =
  /\b(password|passwd|pwd|token|secret|api_?key|authorization|cookie|set-cookie)(\s*[:=]\s*)([^\s,;'"`]+)/gi;
const URL_QUERY_RE = /(https?:\/\/[^\s?#]+)[?#][^\s"')]+/g;

export interface SanitizedTextResult {
  value: string;
  redacted: boolean;
  truncated: boolean;
}

/**
 * Strip query strings, fragments, userinfo credentials, emails, and JWTs from URLs or paths.
 * Preserves relative paths (e.g. "/api/cart/coupon") without turning them into fake hosts.
 */
export function sanitizeUrl(rawUrl: string, privacy?: Partial<PrivacyConfig>): string {
  const stripQuery = privacy?.stripQueryParams ?? true;
  const stripHash = privacy?.stripFragments ?? true;
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return "/";
  }

  let output: string;
  const isAbsolute = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed);

  try {
    if (isAbsolute) {
      const parsed = new URL(trimmed);
      parsed.username = "";
      parsed.password = "";
      if (stripQuery) parsed.search = "";
      if (stripHash) parsed.hash = "";
      output = parsed.toString();
    } else {
      const parsed = new URL(trimmed, "http://placeholder.invalid");
      if (stripQuery) parsed.search = "";
      if (stripHash) parsed.hash = "";
      output = `${parsed.pathname}${parsed.search}${parsed.hash}`;
    }
  } catch {
    output = trimmed;
    if (stripHash) {
      const hashIdx = output.indexOf("#");
      if (hashIdx >= 0) output = output.slice(0, hashIdx);
    }
    if (stripQuery) {
      const qIdx = output.indexOf("?");
      if (qIdx >= 0) output = output.slice(0, qIdx);
    }
  }

  output = output.replace(EMAIL_RE, "[EMAIL_REDACTED]").replace(JWT_RE, "[TOKEN_REDACTED]");
  if (output.length > MAX_URL_LENGTH) {
    output = output.slice(0, MAX_URL_LENGTH);
  }
  return output;
}

export function sanitizeText(
  raw: string,
  maxLength: number = MAX_MESSAGE_LENGTH,
): SanitizedTextResult {
  let value = raw;
  let redacted = false;

  const replaceCheck = (pattern: RegExp, replacement: string): void => {
    const next = value.replace(pattern, replacement);
    if (next !== value) {
      redacted = true;
      value = next;
    }
  };

  replaceCheck(BEARER_RE, "$1 [TOKEN_REDACTED]");
  replaceCheck(JWT_RE, "[TOKEN_REDACTED]");
  replaceCheck(URL_QUERY_RE, "$1?[REDACTED]");
  replaceCheck(KV_SECRET_RE, "$1$2[REDACTED]");
  replaceCheck(EMAIL_RE, "[EMAIL_REDACTED]");

  let truncated = false;
  if (value.length > maxLength) {
    value = value.slice(0, maxLength);
    truncated = true;
  }
  return { value, redacted, truncated };
}

/** Never blindly JSON-serialize arbitrary objects (could hold tokens/PII/circular refs). */
export function describeUnknownError(value: unknown): {
  errorType: string;
  message: string;
  stackSummary?: string;
} {
  if (value instanceof Error) {
    const errorType = (value.name || "Error").slice(0, 128);
    const message = value.message || errorType;
    if (typeof value.stack === "string" && value.stack.trim()) {
      return { errorType, message, stackSummary: value.stack };
    }
    return { errorType, message };
  }
  if (typeof value === "string") {
    return { errorType: "Error", message: value };
  }
  if (typeof value === "number" || typeof value === "boolean") {
    return { errorType: typeof value, message: String(value) };
  }
  if (value === null || value === undefined) {
    return { errorType: "EmptyError", message: "No error value provided" };
  }
  return { errorType: "NonErrorObject", message: "[non-Error value omitted for privacy]" };
}

export function isBlockedElement(element: Element, privacy: PrivacyConfig): boolean {
  const tag = element.tagName.toLowerCase();
  if (privacy.maskAllInputs && (tag === "input" || tag === "textarea" || tag === "select")) {
    return true;
  }
  for (const selector of privacy.blockSelectors) {
    try {
      if (element.closest(selector) !== null) {
        return true;
      }
    } catch {
      // Ignore invalid user-supplied CSS selector instead of breaking host page.
    }
  }
  return false;
}

export interface SafeElementMatch {
  selector: string;
  elementId?: string;
  tagName: string;
}

/** Match only opt-in configured selectors; never read input values or arbitrary DOM text. */
export function matchSafeClickTarget(
  target: EventTarget | null,
  clickSelectors: string[],
  privacy: PrivacyConfig,
): SafeElementMatch | null {
  if (typeof Element === "undefined" || !(target instanceof Element)) {
    return null;
  }
  if (isBlockedElement(target, privacy)) {
    return null;
  }
  for (const candidateSelector of clickSelectors) {
    let matched: Element | null = null;
    try {
      matched = target.closest(candidateSelector);
    } catch {
      continue;
    }
    if (!matched || isBlockedElement(matched, privacy)) {
      continue;
    }
    const reproId = matched.getAttribute("data-repro-id");
    const testId = matched.getAttribute("data-testid");
    const elementId = reproId ?? testId ?? (matched.id ? matched.id : undefined);
    const selector = reproId
      ? `[data-repro-id='${reproId.slice(0, 80)}']`
      : testId
        ? `[data-testid='${testId.slice(0, 80)}']`
        : candidateSelector.slice(0, 256);

    const base: SafeElementMatch = {
      selector,
      tagName: matched.tagName.toLowerCase().slice(0, 32),
    };
    if (elementId) {
      base.elementId = elementId.slice(0, 128);
    }
    return base;
  }
  return null;
}
