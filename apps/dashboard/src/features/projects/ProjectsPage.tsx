import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { Plus } from "lucide-react";
import { api, ApiError } from "../../lib/api";
import { formatRelativeTime } from "../../lib/format";
import type { ProjectEnvironment, ProjectOut } from "../../types/api";
import { Badge } from "../../components/ui/Badge";
import { Button } from "../../components/ui/Button";
import { Card, Input } from "../../components/ui/Input";
import { Modal } from "../../components/ui/Modal";
import { EmptyState, ErrorState, LoadingSkeleton } from "../../components/ui/States";
import { useToast } from "../../components/ui/Toast";

const ENVIRONMENTS: readonly ProjectEnvironment[] = [
  "local",
  "development",
  "test",
  "staging",
  "production",
];

export function ProjectsPage() {
  const { notify } = useToast();
  const [projects, setProjects] = useState<ProjectOut[]>([]);
  const [includeArchived, setIncludeArchived] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<ApiError | null>(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState("");
  const [environment, setEnvironment] = useState<ProjectEnvironment>("staging");
  const [originsText, setOriginsText] = useState("http://localhost:5174");
  const [retentionDays, setRetentionDays] = useState("30");
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await api.listProjects(includeArchived);
      setProjects(list);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err
          : new ApiError(0, "UNKNOWN", "Failed to load projects.", null),
      );
    } finally {
      setLoading(false);
    }
  }, [includeArchived]);

  useEffect(() => {
    void load();
  }, [load]);

  const onCreate = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const origins = originsText
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const parsedDays = Number(retentionDays);
    if (!Number.isInteger(parsedDays) || parsedDays < 1 || parsedDays > 365) {
      setFormError("Retention days must be an integer between 1 and 365.");
      return;
    }

    setSubmitting(true);
    try {
      await api.createProject({
        name: name.trim(),
        environment,
        allowed_origins: origins,
        retention_days: parsedDays,
      });
      notify("Project created.");
      setCreateOpen(false);
      setName("");
      await load();
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : "Could not create project.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-[#232C3D] pb-5">
        <div>
          <h1 className="text-xl font-semibold text-[#E6EDF7]">Projects</h1>
          <p className="mt-1 text-sm text-[#94A3B8]">
            Each project isolates one application environment, its SDK write keys, and sessions.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <label className="flex items-center gap-2 text-xs text-[#94A3B8]">
            <input
              type="checkbox"
              checked={includeArchived}
              onChange={(e) => setIncludeArchived(e.target.checked)}
              className="rounded border-[#232C3D] bg-[#0B0E14]"
            />
            Show archived
          </label>
          <Button onClick={() => setCreateOpen(true)}>
            <Plus className="h-4 w-4" aria-hidden="true" /> New Project
          </Button>
        </div>
      </header>

      {loading ? <LoadingSkeleton rows={3} /> : null}
      {!loading && error ? (
        <ErrorState
          message={error.message}
          requestId={error.requestId}
          onRetry={() => void load()}
        />
      ) : null}

      {!loading && !error && projects.length === 0 ? (
        <EmptyState
          title="No projects configured"
          description="Create a project (for example Checkout Staging) to issue a scoped SDK write key."
          action={
            <Button onClick={() => setCreateOpen(true)}>
              <Plus className="h-4 w-4" aria-hidden="true" /> New Project
            </Button>
          }
        />
      ) : null}

      {!loading && !error && projects.length > 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {projects.map((proj) => (
            <Card key={proj.id} className="p-5 flex flex-col gap-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <Link
                    to={`/projects/${proj.id}`}
                    className="text-sm font-semibold text-[#E6EDF7] hover:text-[#60A5FA] block truncate"
                  >
                    {proj.name}
                  </Link>
                  <p className="mt-0.5 text-[11px] font-mono-code text-[#64748B] truncate">
                    {proj.id}
                  </p>
                </div>
                <div className="flex gap-1.5 shrink-0">
                  <Badge label={proj.environment} tone="info" />
                  {proj.archived_at ? <Badge label="Archived" tone="warning" /> : null}
                </div>
              </div>
              <div className="flex items-center justify-between text-xs text-[#94A3B8] border-t border-[#232C3D] pt-3">
                <span>Retention: {proj.retention_days}d</span>
                <span>Updated {formatRelativeTime(proj.updated_at)}</span>
              </div>
              <div className="flex gap-2">
                <Link to={`/projects/${proj.id}`} className="flex-1">
                  <Button variant="secondary" size="sm" className="w-full">
                    Setup & Keys
                  </Button>
                </Link>
                <Link to={`/sessions?project=${proj.id}`} className="flex-1">
                  <Button variant="ghost" size="sm" className="w-full border-[#232C3D]">
                    View Sessions
                  </Button>
                </Link>
              </div>
            </Card>
          ))}
        </div>
      ) : null}

      <Modal
        open={createOpen}
        title="Create project"
        description="One environment label per project keeps write keys and retention cleanly isolated."
        onClose={() => setCreateOpen(false)}
      >
        <form onSubmit={(e) => void onCreate(e)} className="space-y-4">
          <Input
            label="Project name"
            required
            maxLength={120}
            placeholder="Checkout App (Staging)"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <div className="space-y-1.5">
            <label htmlFor="proj-env" className="block text-xs font-medium text-[#CBD5E1]">
              Environment
            </label>
            <select
              id="proj-env"
              value={environment}
              onChange={(e) => setEnvironment(e.target.value as ProjectEnvironment)}
              className="w-full rounded-md border border-[#232C3D] bg-[#0B0E14] px-3 py-2 text-sm text-[#E6EDF7]"
            >
              {ENVIRONMENTS.map((env) => (
                <option key={env} value={env}>
                  {env}
                </option>
              ))}
            </select>
          </div>
          <Input
            label="Allowed origins (comma-separated)"
            hint="Exact http(s) origins permitted to send browser ingestion requests. No wildcards."
            value={originsText}
            onChange={(e) => setOriginsText(e.target.value)}
          />
          <Input
            label="Retention days"
            type="number"
            min={1}
            max={365}
            value={retentionDays}
            onChange={(e) => setRetentionDays(e.target.value)}
          />
          {formError ? (
            <p role="alert" className="text-xs text-[#FCA5A5]">
              {formError}
            </p>
          ) : null}
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? "Creating..." : "Create project"}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
