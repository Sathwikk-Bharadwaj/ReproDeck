import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { RefreshCw, Search } from "lucide-react";
import { api, ApiError } from "../../lib/api";
import { formatRelativeTime } from "../../lib/format";
import type { CapsuleOut, ProjectOut } from "../../types/api";
import { Badge, CompletenessBadge } from "../../components/ui/Badge";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Input";
import { EmptyState, ErrorState, LoadingSkeleton } from "../../components/ui/States";

function severityTone(severity: string): "error" | "warning" | "info" | "neutral" {
  if (severity === "critical" || severity === "high") return "error";
  if (severity === "medium") return "warning";
  return "neutral";
}

function statusTone(status: string): "success" | "info" | "warning" | "neutral" {
  if (status === "resolved") return "success";
  if (status === "investigating") return "info";
  if (status === "open") return "warning";
  return "neutral";
}

export function CapsulesPage() {
  const [projects, setProjects] = useState<ProjectOut[]>([]);
  const [capsules, setCapsules] = useState<CapsuleOut[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<ApiError | null>(null);

  const [queryInput, setQueryInput] = useState("");
  const [activeQuery, setActiveQuery] = useState("");
  const [projectFilter, setProjectFilter] = useState("");
  const [severityFilter, setSeverityFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");

  useEffect(() => {
    void api.listProjects(true).then(setProjects).catch(() => setProjects([]));
  }, []);

  const load = useCallback(
    async (cursor?: string) => {
      if (!cursor) setLoading(true);
      setError(null);
      try {
        const params: Parameters<typeof api.listCapsules>[0] = { limit: 25 };
        if (cursor) params.cursor = cursor;
        if (projectFilter) params.project_id = projectFilter;
        if (severityFilter) params.severity = severityFilter;
        if (statusFilter) params.status = statusFilter;
        if (activeQuery) params.q = activeQuery;
        const page = await api.listCapsules(params);
        setCapsules((prev) => (cursor ? [...prev, ...page.items] : page.items));
        setNextCursor(page.next_cursor);
        setHasMore(page.has_more);
      } catch (err) {
        setError(
          err instanceof ApiError
            ? err
            : new ApiError(0, "UNKNOWN", "Failed to load Bug Capsules.", null),
        );
      } finally {
        setLoading(false);
      }
    },
    [activeQuery, projectFilter, severityFilter, statusFilter],
  );

  useEffect(() => {
    void load();
  }, [load]);

  const onSearch = (e: FormEvent) => {
    e.preventDefault();
    setActiveQuery(queryInput.trim());
  };

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-[#232C3D] pb-5">
        <div>
          <h1 className="text-xl font-semibold text-[#E6EDF7]">Bug Capsules</h1>
          <p className="mt-1 text-sm text-[#94A3B8]">
            Shareable, authenticated investigation packages preserving evidence and developer notes.
          </p>
        </div>
        <Button variant="secondary" size="sm" onClick={() => void load()} disabled={loading}>
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} /> Refresh
        </Button>
      </header>

      <Card className="p-4">
        <form onSubmit={onSearch} className="flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 min-w-[200px]">
            <Search
              className="absolute left-3 top-2.5 h-4 w-4 text-[#64748B]"
              aria-hidden="true"
            />
            <input
              aria-label="Search Bug Capsules"
              value={queryInput}
              onChange={(e) => setQueryInput(e.target.value)}
              placeholder="Search title, summary, ticket, or session ref..."
              className="w-full rounded-md border border-[#232C3D] bg-[#0B0E14] pl-9 pr-3 py-1.5 text-xs text-[#E6EDF7] placeholder-[#64748B]"
            />
          </div>
          <select
            aria-label="Filter by project"
            value={projectFilter}
            onChange={(e) => setProjectFilter(e.target.value)}
            className="rounded-md border border-[#232C3D] bg-[#0B0E14] px-2.5 py-1.5 text-xs text-[#E6EDF7]"
          >
            <option value="">All projects</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} ({p.environment})
              </option>
            ))}
          </select>
          <select
            aria-label="Filter by severity"
            value={severityFilter}
            onChange={(e) => setSeverityFilter(e.target.value)}
            className="rounded-md border border-[#232C3D] bg-[#0B0E14] px-2.5 py-1.5 text-xs text-[#E6EDF7]"
          >
            <option value="">All severities</option>
            <option value="critical">Critical</option>
            <option value="high">High</option>
            <option value="medium">Medium</option>
            <option value="low">Low</option>
          </select>
          <select
            aria-label="Filter by status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded-md border border-[#232C3D] bg-[#0B0E14] px-2.5 py-1.5 text-xs text-[#E6EDF7]"
          >
            <option value="">All statuses</option>
            <option value="draft">Draft</option>
            <option value="open">Open</option>
            <option value="investigating">Investigating</option>
            <option value="resolved">Resolved</option>
            <option value="wont_fix">Won&apos;t fix</option>
          </select>
          <Button type="submit" size="sm">
            Search
          </Button>
        </form>
      </Card>

      {loading ? <LoadingSkeleton rows={4} /> : null}
      {!loading && error ? (
        <ErrorState
          message={error.message}
          requestId={error.requestId}
          onRetry={() => void load()}
        />
      ) : null}

      {!loading && !error && capsules.length === 0 ? (
        <EmptyState
          title="No Bug Capsules found"
          description="Open any captured session and click Create Bug Capsule to package its timeline and diagnostics."
          action={
            <Link to="/sessions">
              <Button size="sm">Browse Sessions</Button>
            </Link>
          }
        />
      ) : null}

      {!loading && !error && capsules.length > 0 ? (
        <Card className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#232C3D] bg-[#0B0E14]/60 text-[#64748B]">
              <tr>
                <th className="px-4 py-2.5 font-medium">Severity</th>
                <th className="px-4 py-2.5 font-medium">Title</th>
                <th className="px-4 py-2.5 font-medium">Status</th>
                <th className="px-4 py-2.5 font-medium">Project</th>
                <th className="px-4 py-2.5 font-medium">Capture</th>
                <th className="px-4 py-2.5 font-medium text-right">Updated</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#232C3D]">
              {capsules.map((c) => (
                <tr key={c.id} className="hover:bg-[#171E2B]/60">
                  <td className="px-4 py-3">
                    <Badge label={c.severity.toUpperCase()} tone={severityTone(c.severity)} />
                  </td>
                  <td className="px-4 py-3">
                    <Link
                      to={`/capsules/${c.id}`}
                      className="font-medium text-[#E6EDF7] hover:text-[#60A5FA]"
                    >
                      {c.title}
                    </Link>
                    {c.ticket_ref ? (
                      <span className="ml-2 text-[11px] font-mono-code text-[#64748B]">
                        {c.ticket_ref}
                      </span>
                    ) : null}
                  </td>
                  <td className="px-4 py-3">
                    <Badge label={c.status} tone={statusTone(c.status)} />
                  </td>
                  <td className="px-4 py-3 text-[#94A3B8]">
                    {c.project_name} · <span className="font-mono-code">{c.environment}</span>
                  </td>
                  <td className="px-4 py-3">
                    <CompletenessBadge status={c.completeness_status} />
                  </td>
                  <td className="px-4 py-3 text-right text-[#94A3B8]">
                    {formatRelativeTime(c.updated_at)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {hasMore && nextCursor ? (
            <div className="border-t border-[#232C3D] p-3 text-center">
              <Button variant="secondary" size="sm" onClick={() => void load(nextCursor)}>
                Load more capsules
              </Button>
            </div>
          ) : null}
        </Card>
      ) : null}
    </div>
  );
}
