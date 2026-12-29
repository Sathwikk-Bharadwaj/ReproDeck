import { Copy, Lock } from "lucide-react";
import type { EventOut } from "../../types/api";
import { formatOffsetMs, formatUtcTime } from "../../lib/format";
import { Badge, EventBadge } from "../ui/Badge";
import { Button } from "../ui/Button";
import { useToast } from "../ui/Toast";

function safeString(value: unknown): string {
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return "—";
}

function DetailRow({ label, value, mono = false }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-baseline gap-1 sm:gap-4 border-b border-[#232C3D]/70 py-2">
      <dt className="w-36 shrink-0 text-xs text-[#64748B]">{label}</dt>
      <dd
        className={`text-xs text-[#E6EDF7] break-all ${mono ? "font-mono-code" : ""}`}
      >
        {value}
      </dd>
    </div>
  );
}

/**
 * Safe plain-text event inspector. Renders untrusted event payloads exclusively via
 * React text nodes (never dangerouslySetInnerHTML).
 */
export function EventDetailPanel({
  event,
  sessionStartedAt,
}: {
  event: EventOut | null;
  sessionStartedAt: string;
}) {
  const { notify } = useToast();

  if (!event) {
    return (
      <div className="rounded-lg border border-dashed border-[#232C3D] bg-[#111620]/60 p-6 text-center text-xs text-[#94A3B8]">
        Select an event from the timeline to inspect its sanitized metadata.
      </div>
    );
  }

  const data = event.data_json && typeof event.data_json === "object" ? event.data_json : {};
  const isNetwork = event.event_type === "network.completed";
  const isError =
    event.event_type === "console.error" ||
    event.event_type === "window.error" ||
    event.event_type === "promise.rejection";
  const isClick = event.event_type === "interaction.click";
  const requestId = typeof data.request_id === "string" ? data.request_id : null;

  const copyText = async (label: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      notify(`${label} copied.`);
    } catch {
      notify("Clipboard copy failed.", "error");
    }
  };

  return (
    <section
      aria-label="Selected event details"
      className="rounded-lg border border-[#232C3D] bg-[#111620] p-5 space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#232C3D] pb-3">
        <div className="flex items-center gap-2 flex-wrap">
          <EventBadge eventType={event.event_type} dataJson={data} />
          <span className="text-sm font-mono-code text-[#E6EDF7]">{event.event_type}</span>
          <Badge label={`seq #${event.sequence_no}`} tone="neutral" />
          {event.timestamp_estimated ? <Badge label="Estimated timestamp" tone="warning" /> : null}
          {data.redacted === true ? <Badge label="Redacted" tone="warning" /> : null}
          {data.stack_truncated === true ? <Badge label="Stack truncated" tone="warning" /> : null}
        </div>
        <span className="text-xs font-mono-code text-[#94A3B8]">
          {formatOffsetMs(sessionStartedAt, event.occurred_at)}
        </span>
      </div>

      <dl>
        <DetailRow label="Occurred (UTC)" value={formatUtcTime(event.occurred_at)} mono />
        <DetailRow label="Received (UTC)" value={formatUtcTime(event.server_received_at)} mono />
        <DetailRow label="Event ID" value={event.client_event_id} mono />
        <DetailRow label="Route" value={event.route ?? "—"} mono />

        {isNetwork ? (
          <>
            <DetailRow label="Method" value={safeString(data.method)} mono />
            <DetailRow label="Normalized URL" value={safeString(data.url)} mono />
            <DetailRow label="Status" value={safeString(data.status)} mono />
            <DetailRow label="Duration" value={`${safeString(data.duration_ms)} ms`} mono />
            <DetailRow label="Transport" value={safeString(data.transport)} mono />
            {requestId ? (
              <div className="flex items-center justify-between gap-3 border-b border-[#232C3D]/70 py-2">
                <dt className="w-36 shrink-0 text-xs text-[#64748B]">Correlation ID</dt>
                <dd className="flex-1 text-xs font-mono-code text-[#E6EDF7] break-all">
                  {requestId}
                </dd>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => void copyText("Request ID", requestId)}
                >
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" /> Copy
                </Button>
              </div>
            ) : null}
          </>
        ) : null}

        {isClick ? (
          <>
            <DetailRow label="Selector" value={safeString(data.selector)} mono />
            <DetailRow label="Element ID" value={safeString(data.element_id)} mono />
            <DetailRow label="Tag" value={safeString(data.tag_name)} mono />
          </>
        ) : null}

        {isError ? (
          <>
            <DetailRow label="Error type" value={safeString(data.error_type)} mono />
            <DetailRow label="Message" value={safeString(data.message)} />
            {typeof data.filename_origin === "string" ? (
              <DetailRow
                label="Source"
                value={`${data.filename_origin}:${safeString(data.line_no)}:${safeString(data.col_no)}`}
                mono
              />
            ) : null}
          </>
        ) : null}
      </dl>

      {isError && typeof data.stack_summary === "string" ? (
        <div className="space-y-1.5">
          <p className="text-xs font-medium text-[#94A3B8]">Sanitized stack summary</p>
          <pre className="max-h-56 overflow-auto rounded-md border border-[#232C3D] bg-[#0B0E14] p-3 text-xs font-mono-code text-[#CBD5E1] whitespace-pre-wrap break-words">
            {data.stack_summary}
          </pre>
        </div>
      ) : null}

      <div className="flex items-start gap-2 rounded-md border border-[#232C3D] bg-[#0B0E14] px-3 py-2 text-[11px] text-[#94A3B8]">
        <Lock className="h-3.5 w-3.5 shrink-0 mt-0.5 text-[#10B981]" aria-hidden="true" />
        <p>
          Headers, cookies, storage values, passwords, query strings, and request/response bodies
          are excluded by default.
        </p>
      </div>

      <details className="rounded-md border border-[#232C3D] bg-[#0B0E14] p-3">
        <summary className="cursor-pointer text-xs font-medium text-[#94A3B8] hover:text-[#E6EDF7]">
          Raw sanitized event JSON
        </summary>
        <pre className="mt-2 max-h-60 overflow-auto text-[11px] font-mono-code text-[#CBD5E1] whitespace-pre-wrap break-words">
          {JSON.stringify(data, null, 2)}
        </pre>
      </details>
    </section>
  );
}
