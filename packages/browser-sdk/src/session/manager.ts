import type { SessionConfig } from "../types.js";

interface StoredSessionState {
  sessionId: string;
  nextSequenceNo: number;
  startedAtMs: number;
  lastActivityMs: number;
}

function randomId(prefix: string): string {
  const bytes = new Uint8Array(12);
  if (typeof globalThis.crypto !== "undefined" && typeof globalThis.crypto.getRandomValues === "function") {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${prefix}_${hex}`;
}

export function generateEventId(): string {
  return randomId("evt");
}

export function generateBatchId(): string {
  return randomId("bat");
}

/**
 * Per-tab session manager persisting sessionId and monotonic nextSequenceNo
 * together in sessionStorage so reloads never collide on sequence_no (ADR-0008).
 * Gracefully falls back to memory when storage access is denied.
 */
export class SessionManager {
  private readonly config: SessionConfig;
  private memoryState: StoredSessionState | null = null;

  constructor(config: SessionConfig) {
    this.config = config;
  }

  public getSessionId(nowMs: number = Date.now()): string {
    return this.ensureState(nowMs).sessionId;
  }

  public nextSequence(nowMs: number = Date.now()): { sessionId: string; sequenceNo: number } {
    const state = this.ensureState(nowMs);
    const sequenceNo = state.nextSequenceNo;
    state.nextSequenceNo += 1;
    state.lastActivityMs = nowMs;
    this.persist(state);
    return { sessionId: state.sessionId, sequenceNo };
  }

  public rotateSession(nowMs: number = Date.now()): string {
    const state: StoredSessionState = {
      sessionId: randomId("ses"),
      nextSequenceNo: 1,
      startedAtMs: nowMs,
      lastActivityMs: nowMs,
    };
    this.persist(state);
    return state.sessionId;
  }

  private ensureState(nowMs: number): StoredSessionState {
    const current = this.read();
    if (current) {
      const idleExceeded = nowMs - current.lastActivityMs > this.config.inactivityTimeoutMs;
      const maxExceeded = nowMs - current.startedAtMs > this.config.maxDurationMs;
      if (!idleExceeded && !maxExceeded) {
        return current;
      }
    }
    const fresh: StoredSessionState = {
      sessionId: randomId("ses"),
      nextSequenceNo: 1,
      startedAtMs: nowMs,
      lastActivityMs: nowMs,
    };
    this.persist(fresh);
    return fresh;
  }

  private read(): StoredSessionState | null {
    try {
      if (typeof window !== "undefined" && window.sessionStorage) {
        const raw = window.sessionStorage.getItem(this.config.storageKey);
        if (raw) {
          const parsed = JSON.parse(raw) as Partial<StoredSessionState>;
          if (
            typeof parsed.sessionId === "string" &&
            parsed.sessionId.startsWith("ses_") &&
            typeof parsed.nextSequenceNo === "number" &&
            parsed.nextSequenceNo >= 1 &&
            typeof parsed.startedAtMs === "number" &&
            typeof parsed.lastActivityMs === "number"
          ) {
            return {
              sessionId: parsed.sessionId,
              nextSequenceNo: parsed.nextSequenceNo,
              startedAtMs: parsed.startedAtMs,
              lastActivityMs: parsed.lastActivityMs,
            };
          }
        }
      }
    } catch {
      // Storage blocked or corrupted — fall through to memory state.
    }
    return this.memoryState;
  }

  private persist(state: StoredSessionState): void {
    this.memoryState = state;
    try {
      if (typeof window !== "undefined" && window.sessionStorage) {
        window.sessionStorage.setItem(this.config.storageKey, JSON.stringify(state));
      }
    } catch {
      // Keep running with in-memory session state.
    }
  }
}
