import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, Copy, KeyRound, RefreshCw, ShieldAlert } from "lucide-react";
import { api, ApiError } from "../../lib/api";
import { buildSdkSnippet, formatRelativeTime } from "../../lib/format";
import type { ProjectOut, SdkKeyOut } from "../../types/api";
import { Badge } from "../../components/ui/Badge";
import { Button } from "../../components/ui/Button";
import { Card, Input } from "../../components/ui/Input";
import { Modal } from "../../components/ui/Modal";
import { ErrorState, LoadingSkeleton } from "../../components/ui/States";
import { useToast } from "../../components/ui/Toast";

type Tab = "setup" | "keys" | "config";

export function ProjectDetailPage() {
  const { projectId = "" } = useParams();
  const { notify } = useToast();
  const [tab, setTab] = useState<Tab>("setup");
  const [project, setProject] = useState<ProjectOut | null>(null);
  const [keys, setKeys] = useState<SdkKeyOut[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<ApiError | null>(null);

  const [newKeyLabel, setNewKeyLabel] = useState("");
  const [issuedRawKey, setIssuedRawKey] = useState<string | null>(null);
  const [revokeTarget, setRevokeTarget] = useState<SdkKeyOut | null>(null);

  const [editName, setEditName] = useState("");
  const [editOrigins, setEditOrigins] = useState("");
  const [editRetention, setEditRetention] = useState("30");
  const [savingConfig, setSavingConfig] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [proj, keyList] = await Promise.all([
        api.getProject(projectId),
        api.listSdkKeys(projectId),
      ]);
      setProject(proj);
      setKeys(keyList);
      setEditName(proj.name);
      setEditOrigins(proj.allowed_origins.join(", "));
      setEditRetention(String(proj.retention_days));
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err
          : new ApiError(0, "UNKNOWN", "Failed to load project.", null),
      );
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    void load();
  }, [load]);

  const copy = async (label: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      notify(`${label} copied.`);
    } catch {
      notify("Clipboard copy failed.", "error");
    }
  };

  const handleIssueKey = async (e: FormEvent) => {
    e.preventDefault();
    if (!newKeyLabel.trim()) return;
    try {
      const created = await api.createSdkKey(projectId, newKeyLabel.trim());
      setIssuedRawKey(created.raw_key);
      setNewKeyLabel("");
      await load();
    } catch (err) {
      notify(err instanceof ApiError ? err.message : "Failed to issue key.", "error");
    }
  };

  const handleRotate = async (keyId: string) => {
    try {
      const rotated = await api.rotateSdkKey(projectId, keyId);
      setIssuedRawKey(rotated.raw_key);
      notify("Key rotated. Previous key revoked.");
      await load();
    } catch (err) {
      notify(err instanceof ApiError ? err.message : "Failed to rotate key.", "error");
    }
  };

  const handleRevoke = async () => {
    if (!revokeTarget) return;
    try {
      await api.revokeSdkKey(projectId, revokeTarget.id);
      notify("SDK write key revoked.");
      setRevokeTarget(null);
      await load();
    } catch (err) {
      notify(err instanceof ApiError ? err.message : "Failed to revoke key.", "error");
    }
  };

  const handleSaveConfig = async (e: FormEvent) => {
    e.preventDefault();
    setSavingConfig(true);
    try {
      await api.updateProject(projectId, {
        name: editName.trim(),
        allowed_origins: editOrigins
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
        retention_days: Number(editRetention),
      });
      notify("Project configuration saved.");
      await load();
    } catch (err) {
      notify(err instanceof ApiError ? err.message : "Could not save configuration.", "error");
    } finally {
      setSavingConfig(false);
    }
  };

  const toggleArchive = async () => {
    if (!project) return;
    try {
      await api.updateProject(projectId, { archived: !project.archived_at });
      notify(project.archived_at ? "Project restored." : "Project archived.");
      await load();
    } catch (err) {
      notify(err instanceof ApiError ? err.message : "Action failed.", "error");
    }
  };

  if (loading) return <LoadingSkeleton rows={5} />;
  if (error || !project) {
    return (
      <ErrorState
        message={error?.message ?? "Project not found."}
        requestId={error?.requestId}
        onRetry={() => void load()}
      />
    );
  }

  const snippet = buildSdkSnippet(project.environment);

  return (
    <div className="space-y-6">
      <header className="space-y-3 border-b border-[#232C3D] pb-5">
        <Link
          to="/projects"
          className="inline-flex items-center gap-1.5 text-xs text-[#94A3B8] hover:text-[#E6EDF7]"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" /> Back to projects
        </Link>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-xl font-semibold text-[#E6EDF7]">{project.name}</h1>
              <Badge label={project.environment} tone="info" />
              {project.archived_at ? <Badge label="Archived" tone="warning" /> : null}
            </div>
            <p className="mt-1 text-xs font-mono-code text-[#64748B]">{project.id}</p>
          </div>
          <Link to={`/sessions?project=${project.id}`}>
            <Button variant="secondary" size="sm">
              Explore Sessions
            </Button>
          </Link>
        </div>

        <div role="tablist" className="flex gap-2 pt-2">
          {(["setup", "keys", "config"] as const).map((t) => (
            <button
              key={t}
              type="button"
              role="tab"
              aria-selected={tab === t}
              onClick={() => setTab(t)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium border ${
                tab === t
                  ? "bg-[#3B82F6]/15 text-[#93C5FD] border-[#3B82F6]/40"
                  : "bg-[#111620] text-[#94A3B8] border-[#232C3D] hover:text-[#E6EDF7]"
              }`}
            >
              {t === "setup" ? "SDK Setup" : t === "keys" ? `SDK Keys (${keys.length})` : "Configuration"}
            </button>
          ))}
        </div>
      </header>

      {tab === "setup" ? (
        <Card className="p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[#E6EDF7]">Browser SDK Installation</h2>
            <Button variant="secondary" size="sm" onClick={() => void copy("SDK snippet", snippet)}>
              <Copy className="h-3.5 w-3.5" aria-hidden="true" /> Copy snippet
            </Button>
          </div>
          <p className="text-xs text-[#94A3B8]">
            Issue a write-only key from the <strong>SDK Keys</strong> tab, then initialize{" "}
            <code className="font-mono-code text-[#CBD5E1]">@reprodeck/browser</code> in your app.
          </p>
          <pre className="overflow-auto rounded-md border border-[#232C3D] bg-[#0B0E14] p-4 text-xs font-mono-code text-[#CBD5E1]">
            {snippet}
          </pre>
        </Card>
      ) : null}

      {tab === "keys" ? (
        <div className="space-y-4">
          <Card className="p-5">
            <form
              onSubmit={(e) => void handleIssueKey(e)}
              className="flex flex-wrap items-end gap-3"
            >
              <div className="flex-1 min-w-[220px]">
                <Input
                  label="New write key label"
                  placeholder="e.g. Staging web app"
                  required
                  value={newKeyLabel}
                  onChange={(e) => setNewKeyLabel(e.target.value)}
                />
              </div>
              <Button type="submit">
                <KeyRound className="h-4 w-4" aria-hidden="true" /> Issue write key
              </Button>
            </form>
          </Card>

          <Card className="overflow-hidden">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#232C3D] bg-[#0B0E14]/60 text-[#64748B]">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Label</th>
                  <th className="px-4 py-2.5 font-medium">Prefix</th>
                  <th className="px-4 py-2.5 font-medium">Status</th>
                  <th className="px-4 py-2.5 font-medium">Last used</th>
                  <th className="px-4 py-2.5 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#232C3D]">
                {keys.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-6 text-center text-[#94A3B8]">
                      No SDK write keys issued yet.
                    </td>
                  </tr>
                ) : (
                  keys.map((k) => (
                    <tr key={k.id}>
                      <td className="px-4 py-3 font-medium text-[#E6EDF7]">{k.label}</td>
                      <td className="px-4 py-3 font-mono-code text-[#CBD5E1]">{k.key_prefix}…</td>
                      <td className="px-4 py-3">
                        <Badge
                          label={k.revoked_at ? "Revoked" : "Active"}
                          tone={k.revoked_at ? "error" : "success"}
                        />
                      </td>
                      <td className="px-4 py-3 text-[#94A3B8]">
                        {formatRelativeTime(k.last_used_at)}
                      </td>
                      <td className="px-4 py-3 text-right space-x-2">
                        {!k.revoked_at ? (
                          <>
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => void handleRotate(k.id)}
                            >
                              <RefreshCw className="h-3 w-3" aria-hidden="true" /> Rotate
                            </Button>
                            <Button
                              variant="danger"
                              size="sm"
                              onClick={() => setRevokeTarget(k)}
                            >
                              Revoke
                            </Button>
                          </>
                        ) : (
                          <span className="text-[11px] text-[#64748B]">
                            Revoked {formatRelativeTime(k.revoked_at)}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </Card>
        </div>
      ) : null}

      {tab === "config" ? (
        <Card className="p-5 space-y-5 max-w-2xl">
          <form onSubmit={(e) => void handleSaveConfig(e)} className="space-y-4">
            <Input
              label="Project name"
              required
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
            />
            <Input
              label="Allowed origins (comma-separated)"
              hint="Exact http(s) origins only; no wildcards."
              value={editOrigins}
              onChange={(e) => setEditOrigins(e.target.value)}
            />
            <Input
              label="Retention days"
              type="number"
              min={1}
              max={365}
              value={editRetention}
              onChange={(e) => setEditRetention(e.target.value)}
            />
            <Button type="submit" disabled={savingConfig}>
              {savingConfig ? "Saving..." : "Save changes"}
            </Button>
          </form>

          <div className="border-t border-[#232C3D] pt-4 flex items-center justify-between gap-4">
            <div>
              <p className="text-sm font-medium text-[#E6EDF7]">
                {project.archived_at ? "Restore project" : "Archive project"}
              </p>
              <p className="text-xs text-[#94A3B8]">
                Archived projects reject new ingestion requests with HTTP 403.
              </p>
            </div>
            <Button variant="danger" size="sm" onClick={() => void toggleArchive()}>
              {project.archived_at ? "Unarchive" : "Archive"}
            </Button>
          </div>
        </Card>
      ) : null}

      <Modal
        open={issuedRawKey !== null}
        title="Copy your SDK write key now"
        description="For security, ReproDeck stores only a cryptographic hash. This key will never be displayed again."
        onClose={() => setIssuedRawKey(null)}
      >
        <div className="space-y-4">
          <div className="flex items-start gap-2 rounded-md border border-[#F59E0B]/40 bg-[#F59E0B]/10 p-3 text-xs text-[#FCD34D]">
            <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
            <p>This key is scoped solely to event ingestion for this project and cannot read data.</p>
          </div>
          <div className="flex items-center gap-2 rounded-md border border-[#232C3D] bg-[#0B0E14] p-3">
            <code className="flex-1 text-xs font-mono-code text-[#E6EDF7] break-all">
              {issuedRawKey}
            </code>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => issuedRawKey && void copy("Write key", issuedRawKey)}
            >
              <Copy className="h-3.5 w-3.5" aria-hidden="true" /> Copy
            </Button>
          </div>
          <div className="flex justify-end">
            <Button onClick={() => setIssuedRawKey(null)}>I have saved this key</Button>
          </div>
        </div>
      </Modal>

      <Modal
        open={revokeTarget !== null}
        title="Revoke SDK write key?"
        description={`Clients using ${revokeTarget?.key_prefix ?? ""}… will immediately receive HTTP 401 and stop retrying.`}
        onClose={() => setRevokeTarget(null)}
      >
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setRevokeTarget(null)}>
            Cancel
          </Button>
          <Button variant="danger" onClick={() => void handleRevoke()}>
            Confirm revoke
          </Button>
        </div>
      </Modal>
    </div>
  );
}
