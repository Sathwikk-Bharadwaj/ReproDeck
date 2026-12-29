import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, Download, Play, Plus, Save, Trash2 } from "lucide-react";
import { api, ApiError } from "../../lib/api";
import { formatRelativeTime } from "../../lib/format";
import type {
  ReplayAction,
  ReplayPlanOut,
  ReplayRunDetailOut,
  ReplayRunOut,
  ReplayRunStatus,
  ReplayStepPlanItem,
} from "../../types/api";
import { Badge } from "../../components/ui/Badge";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Input";
import { LoadingSkeleton } from "../../components/ui/States";
import { useToast } from "../../components/ui/Toast";

const RUN_TONE: Record<ReplayRunStatus, "info" | "warning" | "success" | "error" | "neutral"> = {
  queued: "info",
  running: "info",
  completed: "success",
  diverged: "warning",
  failed: "error",
  blocked: "error",
  timed_out: "warning",
};

export function ReplayPanel({
  capsuleId,
  readOnly = false,
}: {
  capsuleId: string;
  readOnly?: boolean;
}) {
  const { notify } = useToast();
  const [loading, setLoading] = useState(true);
  const [plan, setPlan] = useState<ReplayPlanOut | null>(null);
  const [baseUrl, setBaseUrl] = useState("");
  const [allowedHostsText, setAllowedHostsText] = useState("");
  const [expectedSig, setExpectedSig] = useState("");
  const [steps, setSteps] = useState<ReplayStepPlanItem[]>([]);
  const [saving, setSaving] = useState(false);
  const [running, setRunning] = useState(false);
  const [runs, setRuns] = useState<ReplayRunOut[]>([]);
  const [selectedRun, setSelectedRun] = useState<ReplayRunDetailOut | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [p, rList] = await Promise.all([
        api.getReplayPlan(capsuleId),
        api.listReplayRuns(capsuleId),
      ]);
      setPlan(p);
      setBaseUrl(p.base_url);
      setAllowedHostsText(p.allowed_hosts.join(", "));
      setExpectedSig(p.expected_error_signature ?? "");
      setSteps(
        p.steps.map((s) => ({
          action: s.action,
          target: s.target,
          source_event_seq: s.source_event_seq ?? null,
          note: s.note ?? null,
        })),
      );
      setRuns(rList);
      if (rList[0]) {
        setSelectedRun(await api.getReplayRun(rList[0].id));
      } else {
        setSelectedRun(null);
      }
    } catch (err) {
      setLoadError(err instanceof ApiError ? err.message : "Failed to load replay plan.");
    } finally {
      setLoading(false);
    }
  }, [capsuleId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleSave = async (): Promise<boolean> => {
    const allowedHosts = allowedHostsText
      .split(",")
      .map((h) => h.trim())
      .filter(Boolean);
    setSaving(true);
    try {
      const updated = await api.saveReplayPlan(capsuleId, {
        base_url: baseUrl.trim(),
        allowed_hosts: allowedHosts,
        steps: steps.map((s) => ({
          action: s.action,
          target: s.target.trim(),
          source_event_seq: s.source_event_seq ?? null,
          note: s.note ?? null,
        })),
        expected_error_signature: expectedSig.trim() || null,
      });
      setPlan(updated);
      notify("Replay plan saved.");
      return true;
    } catch (err) {
      notify(err instanceof ApiError ? err.message : "Failed to save replay plan.", "error");
      return false;
    } finally {
      setSaving(false);
    }
  };

  const handleRun = async () => {
    const saved = await handleSave();
    if (!saved) return;
    setRunning(true);
    try {
      const result = await api.triggerReplayRun(capsuleId);
      setSelectedRun(result);
      setRuns((prev) => [result, ...prev]);
      notify(`Replay finished with status: ${result.status}`);
    } catch (err) {
      notify(err instanceof ApiError ? err.message : "Replay execution failed.", "error");
    } finally {
      setRunning(false);
    }
  };

  const selectRun = async (runId: string) => {
    try {
      setSelectedRun(await api.getReplayRun(runId));
    } catch (err) {
      notify(err instanceof ApiError ? err.message : "Could not load run details.", "error");
    }
  };

  const addStep = () => {
    setSteps((prev) => [...prev, { action: "navigate", target: "/", note: null }]);
  };

  const updateStep = (index: number, patch: Partial<ReplayStepPlanItem>) => {
    setSteps((prev) => prev.map((s, i) => (i === index ? { ...s, ...patch } : s)));
  };

  const removeStep = (index: number) => {
    setSteps((prev) => prev.filter((_, i) => i !== index));
  };

  if (loading) return <LoadingSkeleton rows={5} />;
  if (loadError) {
    return (
      <Card className="p-5 space-y-2 text-xs text-[#FCA5A5]">
        <p>{loadError}</p>
        <Button size="sm" variant="secondary" onClick={() => void loadAll()}>
          Retry
        </Button>
      </Card>
    );
  }

  return (
    <div className="space-y-5">
      <div
        role="note"
        className="flex items-start gap-2.5 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200"
      >
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" aria-hidden="true" />
        <div className="space-y-1">
          <p className="font-medium">
            {plan?.worker_notice ??
              "Controlled Playwright reproduction attempt — not deterministic recreation of the original browser runtime."}
          </p>
          <p className="text-[11px] text-amber-200/80">
            ReproDeck executes only allowlisted <code>navigate</code> and <code>click</code> steps
            in an isolated browser context with SSRF &amp; redirect blocking. Raw passwords,
            cookies, headers, and form inputs are never replayed.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        <Card className="xl:col-span-6 p-4 space-y-4">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div>
              <h2 className="text-xs font-semibold uppercase tracking-wider text-[#94A3B8]">
                Editable Replay Plan
              </h2>
              <p className="text-[11px] text-[#64748B]">
                {plan?.is_saved ? "Saved plan" : "Auto-derived draft from capsule events"}
              </p>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <a
                href={api.getReplayExportUrl(capsuleId)}
                download
                className="inline-flex items-center gap-1.5 rounded-md border border-[#232C3D] bg-[#161D2B] px-2.5 py-1.5 text-xs font-medium text-[#E6EDF7] hover:bg-[#1E2738]"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" /> Export .spec.ts
              </a>
              {!readOnly ? (
                <>
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={saving || running || steps.length === 0}
                    onClick={() => void handleSave()}
                  >
                    <Save className="h-3.5 w-3.5" aria-hidden="true" />
                    {saving ? "Saving..." : "Save plan"}
                  </Button>
                  <Button
                    size="sm"
                    disabled={saving || running || steps.length === 0}
                    onClick={() => void handleRun()}
                  >
                    <Play className="h-3.5 w-3.5" aria-hidden="true" />
                    {running ? "Running..." : "Run controlled replay"}
                  </Button>
                </>
              ) : null}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <label className="space-y-1">
              <span className="text-[#94A3B8]">Target base URL</span>
              <input
                type="url"
                disabled={readOnly}
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
                placeholder="http://127.0.0.1:5174"
                className="w-full rounded-md border border-[#232C3D] bg-[#0B0E14] px-2.5 py-1.5 font-mono-code text-xs text-[#E6EDF7]"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[#94A3B8]">Allowed hosts (comma-separated)</span>
              <input
                type="text"
                disabled={readOnly}
                value={allowedHostsText}
                onChange={(e) => setAllowedHostsText(e.target.value)}
                placeholder="127.0.0.1"
                className="w-full rounded-md border border-[#232C3D] bg-[#0B0E14] px-2.5 py-1.5 font-mono-code text-xs text-[#E6EDF7]"
              />
            </label>
          </div>

          <label className="block space-y-1 text-xs">
            <span className="text-[#94A3B8]">Expected error signature (optional match)</span>
            <input
              type="text"
              disabled={readOnly}
              value={expectedSig}
              onChange={(e) => setExpectedSig(e.target.value)}
              placeholder="e.g. HTTP 500 /api/cart/coupon or TypeError"
              className="w-full rounded-md border border-[#232C3D] bg-[#0B0E14] px-2.5 py-1.5 font-mono-code text-xs text-[#E6EDF7]"
            />
          </label>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-[#94A3B8]">
                Steps ({steps.length}/25)
              </span>
              {!readOnly ? (
                <Button size="sm" variant="secondary" disabled={steps.length >= 25} onClick={addStep}>
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Add step
                </Button>
              ) : null}
            </div>
            <ul className="space-y-2">
              {steps.map((step, idx) => (
                <li
                  key={`${idx}-${step.source_event_seq ?? "m"}`}
                  className="flex items-center gap-2 rounded-md border border-[#232C3D] bg-[#0B0E14] p-2"
                >
                  <span className="w-6 text-center text-[11px] font-mono-code text-[#64748B]">
                    {idx + 1}
                  </span>
                  <select
                    aria-label={`Step ${idx + 1} action`}
                    disabled={readOnly}
                    value={step.action}
                    onChange={(e) =>
                      updateStep(idx, { action: e.target.value as ReplayAction })
                    }
                    className="rounded border border-[#232C3D] bg-[#111620] px-2 py-1 text-xs text-[#E6EDF7]"
                  >
                    <option value="navigate">navigate</option>
                    <option value="click">click</option>
                  </select>
                  <input
                    aria-label={`Step ${idx + 1} target`}
                    disabled={readOnly}
                    type="text"
                    value={step.target}
                    onChange={(e) => updateStep(idx, { target: e.target.value })}
                    placeholder={step.action === "navigate" ? "/checkout" : "#apply-coupon"}
                    className="flex-1 rounded border border-[#232C3D] bg-[#111620] px-2 py-1 font-mono-code text-xs text-[#E6EDF7]"
                  />
                  {!readOnly ? (
                    <button
                      type="button"
                      aria-label={`Remove step ${idx + 1}`}
                      onClick={() => removeStep(idx)}
                      className="rounded p-1 text-[#64748B] hover:bg-[#1E2738] hover:text-[#FCA5A5]"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  ) : null}
                </li>
              ))}
            </ul>
          </div>
        </Card>

        <div className="xl:col-span-6 space-y-4">
          <Card className="p-4 space-y-3">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-[#94A3B8]">
              Replay Attempts ({runs.length})
            </h2>
            {runs.length === 0 ? (
              <p className="text-xs text-[#64748B]">
                No controlled replay attempts yet. Review the steps and run against an allowlisted
                test target.
              </p>
            ) : (
              <ul className="divide-y divide-[#232C3D] max-h-48 overflow-y-auto">
                {runs.map((r) => (
                  <li key={r.id}>
                    <button
                      type="button"
                      onClick={() => void selectRun(r.id)}
                      className={`w-full flex items-center justify-between gap-2 px-2 py-2 text-left text-xs hover:bg-[#161D2B] ${
                        selectedRun?.id === r.id ? "bg-[#161D2B]" : ""
                      }`}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <Badge label={r.status} tone={RUN_TONE[r.status]} />
                        <span className="font-mono-code text-[#CBD5E1] truncate">
                          {r.target_base_url}
                        </span>
                      </span>
                      <span className="text-[11px] text-[#64748B] shrink-0">
                        {formatRelativeTime(r.created_at)}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          {selectedRun ? (
            <Card className="p-4 space-y-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2">
                  <Badge label={selectedRun.status} tone={RUN_TONE[selectedRun.status]} />
                  {selectedRun.reproduced_expected_error ? (
                    <Badge label="Signature reproduced" tone="success" />
                  ) : null}
                </div>
                <span className="text-[11px] font-mono-code text-[#64748B]">
                  {selectedRun.id.slice(0, 8)}
                </span>
              </div>

              {selectedRun.divergence_summary ? (
                <p className="rounded-md border border-[#232C3D] bg-[#0B0E14] p-2.5 text-xs text-[#CBD5E1]">
                  {selectedRun.divergence_summary}
                </p>
              ) : null}

              <div className="space-y-1.5">
                <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[#94A3B8]">
                  Step Results
                </h3>
                <ul className="space-y-1.5 text-xs">
                  {selectedRun.steps.map((s) => (
                    <li
                      key={s.id}
                      className="rounded border border-[#232C3D] bg-[#0B0E14] p-2 space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono-code text-[#E6EDF7] truncate">
                          #{s.step_no} {s.action} {s.target}
                        </span>
                        <span className="flex items-center gap-2 shrink-0">
                          {s.duration_ms !== null ? (
                            <span className="text-[10px] text-[#64748B]">{s.duration_ms}ms</span>
                          ) : null}
                          <Badge
                            label={s.status}
                            tone={
                              s.status === "passed"
                                ? "success"
                                : s.status === "skipped"
                                  ? "neutral"
                                  : "error"
                            }
                          />
                        </span>
                      </div>
                      {s.error_message ? (
                        <p className="text-[11px] text-[#FCA5A5] break-words">{s.error_message}</p>
                      ) : null}
                    </li>
                  ))}
                </ul>
              </div>

              {selectedRun.observed_errors_json.length > 0 ? (
                <div className="space-y-1.5">
                  <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[#94A3B8]">
                    Observed Runtime Signals
                  </h3>
                  <ul className="space-y-1 text-[11px] font-mono-code text-[#FCA5A5]">
                    {selectedRun.observed_errors_json.map((e, i) => (
                      <li key={i} className="rounded bg-[#0B0E14] px-2 py-1 break-words">
                        [{e.kind ?? "error"}] {e.message ?? ""}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}

              {selectedRun.has_screenshot ? (
                <div className="space-y-1.5">
                  <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[#94A3B8]">
                    Captured Screenshot
                  </h3>
                  <img
                    src={api.getReplayScreenshotUrl(selectedRun.id)}
                    crossOrigin="use-credentials"
                    alt={`Controlled replay screenshot for run ${selectedRun.id.slice(0, 8)}`}
                    className="w-full rounded-md border border-[#232C3D]"
                  />
                </div>
              ) : null}
            </Card>
          ) : null}
        </div>
      </div>
    </div>
  );
}
