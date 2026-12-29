import {
  MAX_MESSAGE_LENGTH,
  MAX_STACK_LENGTH,
  describeUnknownError,
  sanitizeText,
  sanitizeUrl,
} from "../privacy/sanitize.js";
import type { PrivacyConfig } from "../types.js";
import { currentRoute, type EmitFn } from "./navigation.js";

export function installErrorCollectors(params: {
  consoleErrors: boolean;
  windowErrors: boolean;
  promiseRejections: boolean;
  privacy: PrivacyConfig;
  emit: EmitFn;
}): () => void {
  const cleanups: Array<() => void> = [];
  let inConsoleHook = false;

  if (params.consoleErrors && typeof console !== "undefined") {
    const origConsoleError = console.error;
    console.error = function patchedConsoleError(...args: unknown[]): void {
      if (!inConsoleHook) {
        inConsoleHook = true;
        try {
          const first = args.length > 0 ? args[0] : undefined;
          const desc = describeUnknownError(first);
          const msg = sanitizeText(desc.message, MAX_MESSAGE_LENGTH);
          const data: Record<string, unknown> = {
            error_type: desc.errorType,
            message: msg.value,
            redacted: msg.redacted,
          };
          if (desc.stackSummary) {
            const stack = sanitizeText(desc.stackSummary, MAX_STACK_LENGTH);
            data.stack_summary = stack.value;
            data.stack_truncated = stack.truncated;
            data.redacted = msg.redacted || stack.redacted;
          }
          params.emit("console.error", data, currentRoute(params.privacy));
        } catch {
          // Never throw inside console.error.
        } finally {
          inConsoleHook = false;
        }
      }
      origConsoleError.apply(console, args);
    };
    cleanups.push(() => {
      console.error = origConsoleError;
    });
  }

  if (typeof window !== "undefined") {
    if (params.windowErrors) {
      const onError = (event: ErrorEvent): void => {
        try {
          const desc = event.error
            ? describeUnknownError(event.error)
            : { errorType: "Error", message: event.message || "Script error" };
          const msg = sanitizeText(desc.message, MAX_MESSAGE_LENGTH);
          const data: Record<string, unknown> = {
            error_type: desc.errorType,
            message: msg.value,
            redacted: msg.redacted,
          };
          if (event.filename) {
            data.filename_origin = sanitizeUrl(event.filename, params.privacy);
          }
          if (typeof event.lineno === "number" && event.lineno >= 0) {
            data.line_no = event.lineno;
          }
          if (typeof event.colno === "number" && event.colno >= 0) {
            data.col_no = event.colno;
          }
          if (desc.stackSummary) {
            const stack = sanitizeText(desc.stackSummary, MAX_STACK_LENGTH);
            data.stack_summary = stack.value;
            data.stack_truncated = stack.truncated;
            data.redacted = msg.redacted || stack.redacted;
          }
          params.emit("window.error", data, currentRoute(params.privacy));
        } catch {
          // Isolate error listener failures.
        }
      };
      window.addEventListener("error", onError);
      cleanups.push(() => window.removeEventListener("error", onError));
    }

    if (params.promiseRejections) {
      const onRejection = (event: PromiseRejectionEvent): void => {
        try {
          const desc = describeUnknownError(event.reason);
          const msg = sanitizeText(desc.message, MAX_MESSAGE_LENGTH);
          const data: Record<string, unknown> = {
            error_type: desc.errorType,
            message: msg.value,
            redacted: msg.redacted,
          };
          if (desc.stackSummary) {
            const stack = sanitizeText(desc.stackSummary, MAX_STACK_LENGTH);
            data.stack_summary = stack.value;
            data.stack_truncated = stack.truncated;
            data.redacted = msg.redacted || stack.redacted;
          }
          params.emit("promise.rejection", data, currentRoute(params.privacy));
        } catch {
          // Isolate rejection listener failures.
        }
      };
      window.addEventListener("unhandledrejection", onRejection);
      cleanups.push(() => window.removeEventListener("unhandledrejection", onRejection));
    }
  }

  return () => {
    for (const cleanup of cleanups) {
      cleanup();
    }
  };
}
