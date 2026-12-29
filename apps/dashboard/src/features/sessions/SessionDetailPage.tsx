import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Layers, Trash2 } from "lucide-react";
import { api, ApiError } from "../../lib/api";
import { formatDuration, formatUtcTime } from "../../lib/format";
import type { CapsuleSeverity, EventOut, SessionDetailOut } from "../../types/api";
import { EventDetailPanel } from "../../components/timeline/EventDetailPanel";
import { EventTimeline } from "../../components/timeline/EventTimeline";
import { Badge, CompletenessBadge } from "../../components/ui/Badge";
import { Button } from "../../components/ui/Button";
import { Input } from "../../components/ui/Input";
import { Modal } from "../../components/ui/Modal";
import { ErrorState, LoadingSkeleton, PartialBanner } from "../../components/ui/States";
import { useToast } from "../../components/ui/Toast";

export function SessionDetailPage() {
  const { sessionId = "" } = useParams();
  const navigate = useNavigate();
  const { notify } = useToast();

  const [session, setSession] = useState<SessionDetailOut | null>(null);
  const [events, setEvents] = useState<EventOut[]>([]);
  const [order, setOrder] = useState<"sequence" | "occurred_at">("sequence");
  const [selectedEvent, setSelectedEvent] = useState<EventOut | null>(null);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<ApiError | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);

  const [capsuleOpen, setCapsuleOpen] = useState(false);
  const [capTitle, setCapTitle] = useState("");
  const [capSeverity, setCapSeverity] = useState<CapsuleSeverity>("high");
  const [capSummary, setCapSummary] = useState("");
  const [capTicket, setCapTicket] = useState("");
  const [creatingCapsule, setCreatingCapsule] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [detail, evtPage] = await Promise.all([
        api.getSession(sessionId),
        api.listSessionEvents(sessionId, { limit: 100, order }),
      ]);
      setSession(detail);
      setEvents(evtPage.items);
      setNextCursor(evtPage.next_cursor);
      setHasMore(evtPage.has_more);
      setSelectedEvent((prev) => prev ?? evtPage.items[0] ?? null);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err
          : new ApiError(0, "UNKNOWN", "Failed to load session.", null),
      );
    } finally {
      setLoading(false);
    }
  }, [sessionId, order]);

  useEffect(() => {
    void load();
  }, [load]);

  const loadMoreEvents = async () => {
    if (!nextCursor) return;
    try {
      const page = await api.listSessionEvents(sessionId, {
        limit: 100,
        order,
        cursor: nextCursor,
      });
      setEvents((prev) => [...prev, ...page.items]);
      setNextCursor(page.next_cursor);
      setHasMore(page.has_more);
    } catch (err) {
      notify(err instanceof ApiError ? err.message : "Failed to load more events.", "error");
    }
  };

  const handleDelete = async () => {
    try {
      await api.deleteSession(sessionId);
      notify("Session deleted.");
      navigate(`/sessions?project=${session?.project_id ?? ""}`, { replace: true });
    } catch (err) {
      notify(err instanceof ApiError ? err.message : "Delete failed.", "error");
    }
  };

  const handleCreateCapsule = async (e: FormEvent) => {
    e.preventDefault();
    if (!session || !capTitle.trim()) return;
    setCreatingCapsule(true);
    try {
      const created = await api.createCapsule({
        session_id: session.id,
        title: capTitle.trim(),
        severity: capSeverity,
        summary: capSummary.trim() || null,
        ticket_ref: capTicket.trim() || null,
      });
      notify("Bug Capsule created.");
      navigate(`/capsules/${created.id}`);
    } catch (err) {
      notify(err instanceof ApiError ? err.message : "Could not create capsule.", "error");
    } finally {
      setCreatingCapsule(false);
    }
  };

  if (loading) return <LoadingSkeleton rows={6} />;
  if (error || !session) {
    return (
      <ErrorState
        message={error?.message ?? "Session not found."}
        requestId={error?.requestId}
        onRetry={() => void load()}
      />
    );
  }

  const warningReasons: string[] = [...session.capture_warnings];
  if (session.sequence_gaps.missing_count > 0) {
    warningReasons.push(`${session.sequence_gaps.missing_count} missing sequence number(s)`);
  }
  if (session.dropped_events_count > 0) {
    warningReasons.push(`${session.dropped_events_count} event(s) dropped by SDK queue`);
  }
  if (session.rejected_events_count > 0) {
    warningReasons.push(`${session.rejected_events_count} event(s) rejected during validation`);
  }

  return (
    <div className="space-y-5">
      <header className="space-y-3 border-b border-[#232C3D] pb-4">
        <Link
          to={`/sessions?project=${session.project_id}`}
          className="inline-flex items-center gap-1.5 text-xs text-[#94A3B8] hover:text-[#E6EDF7]"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" /> Back to sessions
        </Link>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-lg font-semibold font-mono-code text-[#E6EDF7]">
                {session.client_session_id}
              </h1>
              <CompletenessBadge status={session.completeness_status} />
              {session.reported_environment ? (
                <Badge label={session.reported_environment} tone="neutral" />
              ) : null}
            </div>
            <p className="mt-1 text-xs text-[#94A3B8] font-mono-code">
              Started {formatUtcTime(session.started_at)} · Duration{" "}
              {formatDuration(session.started_at, session.last_event_at)} ·{" "}
              {session.browser_family ?? "Unknown browser"} / {session.os_family ?? "Unknown OS"} ·{" "}
              {session.viewport ?? "—"} · SDK {session.sdk_version ?? "—"}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button size="sm" onClick={() => setCapsuleOpen(true)}>
              <Layers className="h-3.5 w-3.5" aria-hidden="true" /> Create Bug Capsule
            </Button>
            <Button variant="danger" size="sm" onClick={() => setDeleteOpen(true)}>
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" /> Delete session
            </Button>
          </div>
        </div>
      </header>

      {warningReasons.length > 0 || session.completeness_status !== "complete" ? (
        <PartialBanner
          title="Capture completeness is partial — inspect warnings before drawing conclusions."
          reasons={warningReasons}
        />
      ) : null}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        <div className="xl:col-span-7 space-y-3">
          <EventTimeline
            events={events}
            sessionStartedAt={session.started_at}
            sequenceGaps={session.sequence_gaps}
            selectedEventId={selectedEvent?.id ?? null}
            order={order}
            onOrderChange={setOrder}
            onSelectEvent={setSelectedEvent}
          />
          {hasMore && nextCursor ? (
            <div className="text-center">
              <Button variant="secondary" size="sm" onClick={() => void loadMoreEvents()}>
                Load more events
              </Button>
            </div>
          ) : null}
        </div>
        <div className="xl:col-span-5 xl:sticky xl:top-6">
          <EventDetailPanel event={selectedEvent} sessionStartedAt={session.started_at} />
        </div>
      </div>

      <Modal
        open={capsuleOpen}
        title="Create Bug Capsule"
        description="Package this session's evidence timeline and snapshot into a shareable investigation."
        onClose={() => setCapsuleOpen(false)}
      >
        <form onSubmit={(e) => void handleCreateCapsule(e)} className="space-y-4">
          <Input
            label="Title"
            required
            placeholder="Cart total incorrect after coupon"
            value={capTitle}
            onChange={(e) => setCapTitle(e.target.value)}
          />
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label htmlFor="cap-sev" className="block text-xs font-medium text-[#CBD5E1]">
                Severity
              </label>
              <select
                id="cap-sev"
                value={capSeverity}
                onChange={(e) => setCapSeverity(e.target.value as CapsuleSeverity)}
                className="w-full rounded-md border border-[#232C3D] bg-[#0B0E14] px-3 py-2 text-sm text-[#E6EDF7]"
              >
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
                <option value="critical">Critical</option>
              </select>
            </div>
            <Input
              label="Ticket reference (optional)"
              placeholder="BUG-402"
              value={capTicket}
              onChange={(e) => setCapTicket(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="cap-summary" className="block text-xs font-medium text-[#CBD5E1]">
              Summary (optional)
            </label>
            <textarea
              id="cap-summary"
              rows={2}
              value={capSummary}
              onChange={(e) => setCapSummary(e.target.value)}
              className="w-full rounded-md border border-[#232C3D] bg-[#0B0E14] px-3 py-2 text-sm text-[#E6EDF7]"
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setCapsuleOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={creatingCapsule}>
              {creatingCapsule ? "Creating..." : "Create capsule"}
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={deleteOpen}
        title="Delete session and raw events?"
        description="This immediately deletes all raw events and ingestion batches associated with this session."
        onClose={() => setDeleteOpen(false)}
      >
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setDeleteOpen(false)}>
            Cancel
          </Button>
          <Button variant="danger" onClick={() => void handleDelete()}>
            Confirm delete
          </Button>
        </div>
      </Modal>
    </div>
  );
}
