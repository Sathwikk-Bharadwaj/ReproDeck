import { sanitizeUrl } from "../privacy/sanitize.js";
import type { PrivacyConfig } from "../types.js";
import { currentRoute, type EmitFn } from "./navigation.js";

const ALLOWED_METHODS = new Set(["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"]);

function normalizeMethod(raw: string | undefined): string {
  const upper = (raw ?? "GET").toUpperCase();
  return ALLOWED_METHODS.has(upper) ? upper : "GET";
}

function isSelfIngestUrl(rawUrl: string, ingestEndpointUrl: string): boolean {
  try {
    const base = typeof window !== "undefined" ? window.location.href : "http://localhost";
    const resolvedTarget = new URL(rawUrl, base);
    const resolvedIngest = new URL(ingestEndpointUrl, base);
    return (
      resolvedTarget.origin === resolvedIngest.origin &&
      resolvedTarget.pathname.startsWith("/api/v1/ingest/")
    );
  } catch {
    return rawUrl.includes("/api/v1/ingest/");
  }
}

function readSafeRequestId(headers: Headers | null): string | undefined {
  if (!headers) {
    return undefined;
  }
  const value = headers.get("x-request-id") ?? headers.get("X-Request-ID");
  if (!value) {
    return undefined;
  }
  return value.trim().slice(0, 128) || undefined;
}

/**
 * Metadata-only fetch + XMLHttpRequest collector.
 * Strictly excludes request/response headers, cookies, and bodies.
 * Excludes ReproDeck's own ingestion URL to prevent infinite recursion storms.
 */
export function installNetworkCollector(params: {
  ingestEndpointUrl: string;
  privacy: PrivacyConfig;
  emit: EmitFn;
}): () => void {
  const cleanups: Array<() => void> = [];

  if (typeof window !== "undefined" && typeof window.fetch === "function") {
    const origFetch = window.fetch;
    window.fetch = async function patchedFetch(
      input: RequestInfo | URL,
      init?: RequestInit,
    ): Promise<Response> {
      let rawUrl = "";
      let method = "GET";
      try {
        if (typeof input === "string") {
          rawUrl = input;
        } else if (input instanceof URL) {
          rawUrl = input.toString();
        } else {
          rawUrl = input.url;
          method = input.method;
        }
        if (init?.method) {
          method = init.method;
        }
      } catch {
        return origFetch.call(window, input, init);
      }

      if (isSelfIngestUrl(rawUrl, params.ingestEndpointUrl)) {
        return origFetch.call(window, input, init);
      }

      const started = performance.now();
      const safeMethod = normalizeMethod(method);
      const safeUrl = sanitizeUrl(rawUrl, params.privacy);
      const route = currentRoute(params.privacy);

      try {
        const response = await origFetch.call(window, input, init);
        try {
          const data: Record<string, unknown> = {
            method: safeMethod,
            url: safeUrl,
            status: response.status,
            duration_ms: Math.max(0, Math.round(performance.now() - started)),
            transport: "fetch",
          };
          const reqId = readSafeRequestId(response.headers);
          if (reqId) {
            data.request_id = reqId;
          }
          params.emit("network.completed", data, route);
        } catch {
          // Never break response delivery.
        }
        return response;
      } catch (err) {
        try {
          params.emit(
            "network.completed",
            {
              method: safeMethod,
              url: safeUrl,
              status: 0,
              duration_ms: Math.max(0, Math.round(performance.now() - started)),
              transport: "fetch",
            },
            route,
          );
        } catch {
          // Never mask the original fetch error.
        }
        throw err;
      }
    };

    cleanups.push(() => {
      window.fetch = origFetch;
    });
  }

  if (typeof XMLHttpRequest !== "undefined") {
    const proto = XMLHttpRequest.prototype;
    const origOpen = proto.open;
    const origSend = proto.send;
    const metaMap = new WeakMap<
      XMLHttpRequest,
      { method: string; rawUrl: string; startedAt: number }
    >();

    proto.open = function patchedOpen(
      this: XMLHttpRequest,
      method: string,
      url: string | URL,
      async?: boolean,
      username?: string | null,
      password?: string | null,
    ): void {
      try {
        metaMap.set(this, {
          method: normalizeMethod(method),
          rawUrl: typeof url === "string" ? url : url.toString(),
          startedAt: 0,
        });
      } catch {
        // Ignore instrumentation metadata errors.
      }
      if (async === undefined) {
        origOpen.call(this, method, url, true);
      } else {
        origOpen.call(this, method, url, async, username ?? null, password ?? null);
      }
    };

    proto.send = function patchedSend(
      this: XMLHttpRequest,
      body?: Document | XMLHttpRequestBodyInit | null,
    ): void {
      const meta = metaMap.get(this);
      if (meta && !isSelfIngestUrl(meta.rawUrl, params.ingestEndpointUrl)) {
        meta.startedAt = performance.now();
        const route = currentRoute(params.privacy);
        const onLoadEnd = (): void => {
          this.removeEventListener("loadend", onLoadEnd);
          try {
            const data: Record<string, unknown> = {
              method: meta.method,
              url: sanitizeUrl(meta.rawUrl, params.privacy),
              status: this.status,
              duration_ms: Math.max(0, Math.round(performance.now() - meta.startedAt)),
              transport: "xhr",
            };
            const reqId = this.getResponseHeader("x-request-id");
            if (reqId && reqId.trim()) {
              data.request_id = reqId.trim().slice(0, 128);
            }
            params.emit("network.completed", data, route);
          } catch {
            // Isolate XHR listener errors.
          }
        };
        this.addEventListener("loadend", onLoadEnd);
      }
      origSend.call(this, body ?? null);
    };

    cleanups.push(() => {
      proto.open = origOpen;
      proto.send = origSend;
    });
  }

  return () => {
    for (const cleanup of cleanups) {
      cleanup();
    }
  };
}
