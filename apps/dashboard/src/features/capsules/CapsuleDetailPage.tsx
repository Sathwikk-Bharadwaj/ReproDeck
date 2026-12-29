import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Copy, Share2, Trash2 } from "lucide-react";
import { api, ApiError } from "../../lib/api";
import { formatRelativeTime, formatUtcTime } from "../../lib/format";
import type {
  CapsuleDetailOut,
  CapsuleNoteType,
  CapsuleStatus,
  EventOut,
  SequenceGapSummary,
  ShareLinkOut,
} from "../../types/api";
import { EventDetailPanel } from "../../components/timeline/EventDetailPanel";
import { EventTimeline } from "../../components/timeline/EventTimeline";
import { ReplayPanel } from "./ReplayPanel";
import { Badge, CompletenessBadge } from "../../components/ui/Badge";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Input";
import { Modal } from "../../components/ui/Modal";
import { ErrorState, LoadingSkeleton, PartialBanner } from "../../components/ui/States";
import { useToast } from "../../components/ui/Toast";

const NOTE_BADGE_TONE: Record<CapsuleNoteType, "info" | "warning" | "success"> = {
  observation: "info",
  hypothesis: "warning",
  resolution: "success",
};

export function CapsuleDetailView({
  initialCapsule,
  readOnlyShared = false,
}: {
  initialCapsule: CapsuleDetailOut;
  readOnlyShared?: boolean;
}) {
  const navigate = useNavigate();
  const { notify } = useToast();

  const [capsule, setCapsule] = useState<CapsuleDetailOut>(initialCapsule);
  const [events, setEvents] = useState<EventOut[]>([]);
  const [gaps, setGaps] = useState<SequenceGapSummary>({ missing_count: 0, missing_sample: [] });
  const [order, setOrder] = useState<"sequence" | "occurred_at">("sequence");
  const [selectedEvent, setSelectedEvent] = useState<EventOut | null>(null);
  const [loadingEvents, setLoadingEvents] = useState(true);

  const [noteType, setNoteType] = useState<CapsuleNoteType>("observation");
  const [noteBody, setNoteBody] = useState("");
  const [addingNote, setAddingNote] = useState(false);

  const [shareOpen, setShareOpen] = useState(false);
  const [shareLinks, setShareLinks] = useState<ShareLinkOut[]>([]);
  const [mintedUrl, setMintedUrl] = useState<string | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<"investigation" | "replay">("investigation");

  useEffect(() => {
    setCapsule(initialCapsule);
  }, [initialCapsule]);

  const loadEvents = useCallback(async () => {
    setLoadingEvents(true);
    try {
      const res = await api.getCapsuleEvents(capsule.id, { limit: 200, order });
      setEvents(res.items);
      setGaps(res.sequence_gaps);
      setSelectedEvent((prev) => prev ?? res.items[0] ?? null);
    } catch {
      setEvents([]);
    } finally {
      setLoadingEvents(false);
    }
  }, [capsule.id, order]);

  useEffect(() => {
    void loadEvents();
  }, [loadEvents]);

  const handleStatusChange = async (nextStatus: CapsuleStatus) => {
    try {
      const updated = await api.updateCapsule(capsule.id, { status: nextStatus });
      setCapsule(updated);
      notify(`Status updated to ${updated.status}.`);
    } catch (err) {
      notify(err instanceof ApiError ? err.message : "Status update failed.", "error");
    }
  };

  const handleAddNote = async (e: FormEvent) => {
    e.preventDefault();
    if (!noteBody.trim()) return;
    setAddingNote(true);
    try {
      const note = await api.addCapsuleNote(capsule.id, {
        note_type: noteType,
        body: noteBody.trim(),
      });
      setCapsule((prev) => ({ ...prev, notes: [...prev.notes, note] }));
      setNoteBody("");
      notify("Investigation note saved.");
    } catch (err) {
      notify(err instanceof ApiError ? err.message : "Could not add note.", "error");
    } finally {
      setAddingNote(false);
    }
  };

  const openShareModal = async () => {
    setShareOpen(true);
    setMintedUrl(null);
    try {
      setShareLinks(await api.listShareLinks(capsule.id));
    } catch {
      setShareLinks([]);
    }
  };

  const mintShareLink = async () => {
    try {
      const res = await api.createShareLink(capsule.id, 168);
      setMintedUrl(`${window.location.origin}${res.share_path}`);
      setShareLinks((prev) => [res.link, ...prev]);
    } catch (err) {
      notify(err instanceof ApiError ? err.message : "Failed to create share link.", "error");
    }
  };

  const revokeShareLink = async (linkId: string) => {
    try {
      await api.revokeShareLink(capsule.id, linkId);
      setShareLinks((prev) =>
        prev.map((l) => (l.id === linkId ? { ...l, revoked_at: new Date().toISOString() } : l)),
      );
      notify("Share link revoked.");
    } catch (err) {
      notify(err instanceof ApiError ? err.message : "Failed to revoke share link.", "error");
    }
  };

  const copyText = async (label: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      notify(`${label} copied.`);
    } catch {
      notify("Clipboard copy failed.", "error");
    }
  };

  const handleDelete = async () => {
    try {
      await api.deleteCapsule(capsule.id);
      notify("Bug Capsule deleted.");
      navigate("/capsules", { replace: true });
    } catch (err) {
      notify(err instanceof ApiError ? err.message : "Delete failed.", "error");
    }
  };

  const snapshot = capsule.session_snapshot_json;

  return (
    <div className="space-y-5">
      <header className="space-y-3 border-b border-[#232C3D] pb-4">
        <Link
          to="/capsules"
          className="inline-flex items-center gap-1.5 text-xs text-[#94A3B8] hover:text-[#E6EDF7]"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" /> Back to Bug Capsules
        </Link>

        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-xl font-semibold text-[#E6EDF7]">{capsule.title}</h1>
              {readOnlyShared ? <Badge label="Shared (auth required)" tone="info" /> : null}
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <Badge
                label={capsule.severity.toUpperCase()}
                tone={
                  capsule.severity === "critical" || capsule.severity === "high"
                    ? "error"
                    : capsule.severity === "medium"
                      ? "warning"
                      : "neutral"
                }
              />
              <Badge label={capsule.environment} tone="neutral" />
              <CompletenessBadge status={capsule.completeness_status} />
              {capsule.ticket_ref ? (
                <Badge label={capsule.ticket_ref} tone="accent" />
              ) : null}
              {capsule.tags.map((tag) => (
                <Badge key={tag} label={`#${tag}`} tone="neutral" />
              ))}
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {!readOnlyShared ? (
              <>
                <select
                  aria-label="Capsule status"
                  value={capsule.status}
                  onChange={(e) => void handleStatusChange(e.target.value as CapsuleStatus)}
                  className="rounded-md border border-[#232C3D] bg-[#111620] px-2.5 py-1.5 text-xs text-[#E6EDF7]"
                >
                  {capsule.allowed_next_statuses.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
                <Button variant="secondary" size="sm" onClick={() => void openShareModal()}>
                  <Share2 className="h-3.5 w-3.5" aria-hidden="true" /> Share
                </Button>
                <Button variant="danger" size="sm" onClick={() => setDeleteOpen(true)}>
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" /> Delete
                </Button>
              </>
            ) : (
              <Badge label={capsule.status} tone="info" />
            )}
          </div>
        </div>
        {capsule.summary ? <p className="text-xs text-[#CBD5E1]">{capsule.summary}</p> : null}
      </header>

      {capsule.session_unavailable ? (
        <PartialBanner
          title="Session unavailable — underlying raw session was deleted or purged."
          reasons={[
            `Original session ref: ${capsule.original_session_ref}`,
            "Audit metadata, snapshot summary, and investigation notes have been preserved.",
          ]}
        />
      ) : capsule.completeness_status !== "complete" ? (
        <PartialBanner
          title="Capture completeness is partial — review warnings before drawing conclusions."
          reasons={capsule.completeness_reasons}
        />
      ) : null}

      <div role="tablist" aria-label="Capsule view" className="flex gap-1 border-b border-[#232C3D]">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "investigation"}
          onClick={() => setActiveTab("investigation")}
          className={`px-3 py-2 text-xs font-medium border-b-2 transition-colors ${
            activeTab === "investigation"
              ? "border-[#3B82F6] text-[#E6EDF7]"
              : "border-transparent text-[#94A3B8] hover:text-[#E6EDF7]"
          }`}
        >
          Investigation
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "replay"}
          onClick={() => setActiveTab("replay")}
          className={`px-3 py-2 text-xs font-medium border-b-2 transition-colors ${
            activeTab === "replay"
              ? "border-[#3B82F6] text-[#E6EDF7]"
              : "border-transparent text-[#94A3B8] hover:text-[#E6EDF7]"
          }`}
        >
          Controlled Replay
        </button>
      </div>

      {activeTab === "replay" ? (
        <ReplayPanel capsuleId={capsule.id} readOnly={readOnlyShared} />
      ) : (
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        <div className="xl:col-span-5">
          {capsule.session_unavailable ? (
            <Card className="p-5 text-xs text-[#94A3B8]">
              Raw event timeline is unavailable because the source session was deleted.
            </Card>
          ) : loadingEvents ? (
            <LoadingSkeleton rows={5} />
          ) : (
            <EventTimeline
              events={events}
              sessionStartedAt={capsule.time_start}
              sequenceGaps={gaps}
              selectedEventId={selectedEvent?.id ?? null}
              order={order}
              onOrderChange={setOrder}
              onSelectEvent={setSelectedEvent}
            />
          )}
        </div>

        <div className="xl:col-span-4 xl:sticky xl:top-6">
          <EventDetailPanel event={selectedEvent} sessionStartedAt={capsule.time_start} />
        </div>

        <aside className="xl:col-span-3 space-y-4">
          <Card className="p-4 space-y-2.5">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-[#94A3B8]">
              Context Snapshot
            </h2>
            <dl className="text-xs space-y-1.5">
              <div className="flex justify-between gap-2">
                <dt className="text-[#64748B]">Session Ref</dt>
                <dd className="font-mono-code text-[#E6EDF7] truncate">
                  {capsule.original_session_ref}
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-[#64748B]">Window</dt>
                <dd className="font-mono-code text-[#CBD5E1] text-right">
                  {formatUtcTime(capsule.time_start).slice(11, 19)}–
                  {formatUtcTime(capsule.time_end).slice(11, 19)}Z
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-[#64748B]">Browser / OS</dt>
                <dd className="text-[#CBD5E1]">
                  {String(snapshot.browser_family ?? "Unknown")} /{" "}
                  {String(snapshot.os_family ?? "Unknown")}
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-[#64748B]">Viewport</dt>
                <dd className="font-mono-code text-[#CBD5E1]">
                  {String(snapshot.viewport ?? "—")}
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-[#64748B]">SDK</dt>
                <dd className="font-mono-code text-[#CBD5E1]">
                  {String(snapshot.sdk_version ?? "—")}
                </dd>
              </div>
            </dl>
          </Card>

          <Card className="p-4 space-y-3">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-[#94A3B8]">
              Investigation Notes
            </h2>
            <p className="text-[11px] text-[#64748B]">
              Distinguish recorded <strong>observations</strong> from inferred{" "}
              <strong>hypotheses</strong>.
            </p>
            {capsule.notes.length === 0 ? (
              <p className="text-xs text-[#64748B]">No notes yet.</p>
            ) : (
              <ul className="space-y-2.5">
                {capsule.notes.map((n) => (
                  <li
                    key={n.id}
                    className="rounded-md border border-[#232C3D] bg-[#0B0E14] p-2.5 space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <Badge label={n.note_type} tone={NOTE_BADGE_TONE[n.note_type]} />
                      <span className="text-[10px] text-[#64748B]">
                        {n.author_name ?? "Deleted user"} · {formatRelativeTime(n.created_at)}
                      </span>
                    </div>
                    <p className="text-xs text-[#E6EDF7] whitespace-pre-wrap break-words">
                      {n.body}
                    </p>
                  </li>
                ))}
              </ul>
            )}

            {!readOnlyShared ? (
              <form onSubmit={(e) => void handleAddNote(e)} className="space-y-2 pt-2 border-t border-[#232C3D]">
                <select
                  aria-label="Note type"
                  value={noteType}
                  onChange={(e) => setNoteType(e.target.value as CapsuleNoteType)}
                  className="w-full rounded-md border border-[#232C3D] bg-[#0B0E14] px-2 py-1 text-xs text-[#E6EDF7]"
                >
                  <option value="observation">Observation (recorded fact)</option>
                  <option value="hypothesis">Hypothesis (inferred)</option>
                  <option value="resolution">Resolution (fix summary)</option>
                </select>
                <textarea
                  aria-label="Note body"
                  rows={3}
                  required
                  value={noteBody}
                  onChange={(e) => setNoteBody(e.target.value)}
                  placeholder="Record evidence or hypothesis..."
                  className="w-full rounded-md border border-[#232C3D] bg-[#0B0E14] p-2 text-xs text-[#E6EDF7] placeholder-[#64748B]"
                />
                <Button type="submit" size="sm" className="w-full" disabled={addingNote}>
                  {addingNote ? "Saving..." : "Add note"}
                </Button>
              </form>
            ) : null}
          </Card>
        </aside>
      </div>
      )}

      <Modal
        open={shareOpen}
        title="Internal capsule share link"
        description="Links never expose public anonymous access — recipients must be signed into this workspace."
        onClose={() => setShareOpen(false)}
      >
        <div className="space-y-4">
          <Button size="sm" onClick={() => void mintShareLink()}>
            Generate 7-day share link
          </Button>
          {mintedUrl ? (
            <div className="flex items-center gap-2 rounded-md border border-[#3B82F6]/40 bg-[#0B0E14] p-2.5">
              <code className="flex-1 text-[11px] font-mono-code text-[#E6EDF7] break-all">
                {mintedUrl}
              </code>
              <Button size="sm" variant="secondary" onClick={() => void copyText("Share URL", mintedUrl)}>
                <Copy className="h-3.5 w-3.5" aria-hidden="true" /> Copy
              </Button>
            </div>
          ) : null}
          {shareLinks.length > 0 ? (
            <ul className="divide-y divide-[#232C3D] text-xs">
              {shareLinks.map((l) => (
                <li key={l.id} className="flex items-center justify-between py-2">
                  <span className="text-[#94A3B8]">
                    Created {formatRelativeTime(l.created_at)}
                  </span>
                  {l.revoked_at ? (
                    <Badge label="Revoked" tone="error" />
                  ) : (
                    <Button
                      variant="danger"
                      size="sm"
                      onClick={() => void revokeShareLink(l.id)}
                    >
                      Revoke
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      </Modal>

      <Modal
        open={deleteOpen}
        title="Delete Bug Capsule?"
        description="Deletes this capsule, its investigation notes, and share links. The raw session is unaffected."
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

export function CapsuleDetailPage() {
  const { capsuleId = "" } = useParams();
  const [capsule, setCapsule] = useState<CapsuleDetailOut | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<ApiError | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setCapsule(await api.getCapsule(capsuleId));
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err
          : new ApiError(0, "UNKNOWN", "Failed to load Bug Capsule.", null),
      );
    } finally {
      setLoading(false);
    }
  }, [capsuleId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading) return <LoadingSkeleton rows={6} />;
  if (error || !capsule) {
    return (
      <ErrorState
        message={error?.message ?? "Bug Capsule not found."}
        requestId={error?.requestId}
        onRetry={() => void load()}
      />
    );
  }
  return <CapsuleDetailView initialCapsule={capsule} />;
}
