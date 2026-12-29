import { useMemo, useState, type KeyboardEvent } from "react";
import { AlertTriangle, Crosshair } from "lucide-react";
import type { EventOut, SequenceGapSummary } from "../../types/api";
import { formatOffsetMs } from "../../lib/format";
import { EventBadge } from "../ui/Badge";
import { Button } from "../ui/Button";
import { EmptyState } from "../ui/States";

export type TimelineFilter = "all" | "errors" | "network" | "navigation" | "clicks";

const FILTER_OPTIONS: readonly { id: TimelineFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "errors", label: "Errors" },
  { id: "network", label: "Network" },
  { id: "navigation", label: "Navigation" },
  { id: "clicks", label: "Clicks" },
];

function isErrorEvent(ev: EventOut): boolean {
  if (
    ev.event_type === "console.error" ||
    ev.event_type === "window.error" ||
    ev.event_type === "promise.rejection"
  ) {
    return true;
  }
  if (ev.event_type === "network.completed") {
    const status = typeof ev.data_json?.status === "number" ? ev.data_json.status : 0;
    return status === 0 || status >= 500;
  }
  return false;
}

function summarizeEvent(ev: EventOut): string {
  const data = ev.data_json && typeof ev.data_json === "object" ? ev.data_json : {};
  switch (ev.event_type) {
    case "page.view":
      return typeof data.route === "string" ? data.route : ev.route ?? "/";
    case "route.change":
      return `${String(data.from_route ?? "?")} → ${String(data.to_route ?? "?")}`;
    case "interaction.click":
      return typeof data.element_id === "string"
        ? data.element_id
        : typeof data.selector === "string"
          ? data.selector
          : "configured click";
    case "network.completed":
      return `${String(data.method ?? "GET")} ${String(data.url ?? "/")}`;
    case "console.error":
    case "window.error":
    case "promise.rejection":
      return `${String(data.error_type ?? "Error")}: ${String(data.message ?? "")}`;
    default:
      return `Unsupported event (${ev.event_type})`;
  }
}

function matchesFilter(ev: EventOut, filter: TimelineFilter): boolean {
  switch (filter) {
    case "errors":
      return isErrorEvent(ev);
    case "network":
      return ev.event_type === "network.completed";
    case "navigation":
      return ev.event_type === "page.view" || ev.event_type === "route.change";
    case "clicks":
      return ev.event_type === "interaction.click";
    default:
      return true;
  }
}

export function EventTimeline({
  events,
  sessionStartedAt,
  sequenceGaps,
  selectedEventId,
  order,
  onOrderChange,
  onSelectEvent,
}: {
  events: EventOut[];
  sessionStartedAt: string;
  sequenceGaps: SequenceGapSummary;
  selectedEventId: string | null;
  order: "sequence" | "occurred_at";
  onOrderChange: (order: "sequence" | "occurred_at") => void;
  onSelectEvent: (event: EventOut) => void;
}) {
  const [filter, setFilter] = useState<TimelineFilter>("all");

  const visible = useMemo(
    () => events.filter((ev) => matchesFilter(ev, filter)),
    [events, filter],
  );

  const firstError = useMemo(() => visible.find(isErrorEvent) ?? events.find(isErrorEvent), [
    events,
    visible,
  ]);

  const gapSet = useMemo(() => new Set(sequenceGaps.missing_sample), [sequenceGaps]);

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>, idx: number) => {
    if (event.key === "ArrowDown" && idx + 1 < visible.length) {
      event.preventDefault();
      const next = visible[idx + 1];
      if (next) onSelectEvent(next);
    } else if (event.key === "ArrowUp" && idx - 1 >= 0) {
      event.preventDefault();
      const prev = visible[idx - 1];
      if (prev) onSelectEvent(prev);
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div role="tablist" aria-label="Filter events by type" className="flex flex-wrap gap-1">
          {FILTER_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              role="tab"
              aria-selected={filter === opt.id}
              onClick={() => setFilter(opt.id)}
              className={`rounded-md px-2.5 py-1 text-xs font-medium border transition-colors ${
                filter === opt.id
                  ? "bg-[#3B82F6]/15 text-[#93C5FD] border-[#3B82F6]/40"
                  : "bg-[#111620] text-[#94A3B8] border-[#232C3D] hover:text-[#E6EDF7]"
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <select
            aria-label="Event ordering"
            value={order}
            onChange={(e) => onOrderChange(e.target.value as "sequence" | "occurred_at")}
            className="rounded-md border border-[#232C3D] bg-[#111620] px-2 py-1 text-xs text-[#CBD5E1]"
          >
            <option value="sequence">Order: sequence_no</option>
            <option value="occurred_at">Order: occurred_at</option>
          </select>

          {firstError ? (
            <Button
              size="sm"
              variant="danger"
              onClick={() => {
                if (!visible.includes(firstError)) setFilter("all");
                onSelectEvent(firstError);
              }}
            >
              <Crosshair className="h-3.5 w-3.5" aria-hidden="true" />
              Jump to error
            </Button>
          ) : null}
        </div>
      </div>

      {visible.length === 0 ? (
        <EmptyState
          title="No matching events"
          description={
            events.length === 0
              ? "No events have been ingested for this session yet."
              : "Adjust the event-type filter to inspect other captured events."
          }
        />
      ) : (
        <ol
          aria-label="Investigation event timeline"
          className="rounded-lg border border-[#232C3D] bg-[#111620] divide-y divide-[#232C3D]/80 overflow-hidden"
        >
          {visible.map((ev, idx) => {
            const selected = ev.id === selectedEventId;
            const prevSeq = idx > 0 ? visible[idx - 1]?.sequence_no ?? null : null;
            const hasGapBefore =
              filter === "all" &&
              order === "sequence" &&
              prevSeq !== null &&
              ev.sequence_no - prevSeq > 1;
            const sampleMissing =
              hasGapBefore && gapSet.size > 0
                ? [...gapSet].filter((s) => prevSeq !== null && s > prevSeq && s < ev.sequence_no)
                : [];
            const errRow = isErrorEvent(ev);

            return (
              <li key={ev.id}>
                {hasGapBefore ? (
                  <div
                    role="note"
                    className="flex items-center gap-2 bg-[#F59E0B]/10 px-3 py-1.5 text-[11px] font-mono-code text-[#FCD34D] border-b border-[#F59E0B]/20"
                  >
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    Sequence gap detected
                    {sampleMissing.length > 0 ? ` (missing #${sampleMissing.join(", #")})` : ""}
                  </div>
                ) : null}

                <button
                  type="button"
                  onClick={() => onSelectEvent(ev)}
                  onKeyDown={(e) => handleKeyDown(e, idx)}
                  aria-current={selected ? "true" : undefined}
                  className={`w-full text-left px-3 py-2.5 flex items-center gap-3 transition-colors focus:outline-none focus:ring-2 focus:ring-inset focus:ring-[#3B82F6]/60 ${
                    selected
                      ? "bg-[#171E2B] border-l-2 border-l-[#3B82F6]"
                      : errRow
                        ? "bg-[#EF4444]/[0.04] hover:bg-[#171E2B]/80"
                        : "hover:bg-[#171E2B]/60"
                  }`}
                >
                  <span className="w-8 shrink-0 text-[11px] font-mono-code text-[#64748B]">
                    #{ev.sequence_no}
                  </span>
                  <EventBadge eventType={ev.event_type} dataJson={ev.data_json} />
                  <span className="flex-1 min-w-0 truncate text-xs text-[#E6EDF7] font-mono-code">
                    {summarizeEvent(ev)}
                  </span>
                  {ev.timestamp_estimated ? (
                    <span
                      title="Timestamp estimated or clock skew detected"
                      className="text-[10px] font-mono-code text-[#FCD34D] border border-[#F59E0B]/30 rounded px-1"
                    >
                      EST
                    </span>
                  ) : null}
                  <span className="shrink-0 text-[11px] font-mono-code text-[#64748B]">
                    {formatOffsetMs(sessionStartedAt, ev.occurred_at)}
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
