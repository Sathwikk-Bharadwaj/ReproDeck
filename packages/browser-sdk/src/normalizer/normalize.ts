import { generateEventId } from "../session/manager.js";
import type { ClientContext, EventEnvelope, EventType } from "../types.js";

export function normalizeEvent<TData extends Record<string, unknown>>(params: {
  sequenceNo: number;
  eventType: EventType;
  route: string | null;
  data: TData;
  occurredAt?: string | null;
}): EventEnvelope<TData> {
  return {
    event_id: generateEventId(),
    sequence_no: params.sequenceNo,
    event_type: params.eventType,
    occurred_at: params.occurredAt === undefined ? new Date().toISOString() : params.occurredAt,
    payload_version: 1,
    route: params.route,
    data: params.data,
  };
}

export function detectClientContext(): ClientContext {
  if (typeof navigator === "undefined" || typeof window === "undefined") {
    return { browser_family: "Unknown", os_family: "Unknown", viewport: "0x0" };
  }

  const ua = navigator.userAgent;
  let browser = "Other";
  if (/Edg\//.test(ua)) browser = "Edge";
  else if (/Chrome\//.test(ua) && !/Chromium\//.test(ua)) browser = "Chrome";
  else if (/Firefox\//.test(ua)) browser = "Firefox";
  else if (/Safari\//.test(ua) && !/Chrome\//.test(ua)) browser = "Safari";

  let os = "Other";
  if (/Windows/i.test(ua)) os = "Windows";
  else if (/Mac OS X|Macintosh/i.test(ua)) os = "macOS";
  else if (/Android/i.test(ua)) os = "Android";
  else if (/iPhone|iPad|iOS/i.test(ua)) os = "iOS";
  else if (/Linux/i.test(ua)) os = "Linux";

  return {
    browser_family: browser,
    os_family: os,
    viewport: `${window.innerWidth}x${window.innerHeight}`,
  };
}
