import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Activity, AlertTriangle, CheckCircle2, FolderKanban, RefreshCw } from "lucide-react";
import { api, ApiError } from "../../lib/api";
import { fetchBackendHealth, type BackendHealthSnapshot } from "../../lib/health";
import { formatRelativeTime } from "../../lib/format";
import type { OverviewResponse } from "../../types/api";
import { Badge } from "../../components/ui/Badge";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Input";
import { EmptyState, ErrorState, LoadingSkeleton } from "../../components/ui/States";

export function OverviewPage() {
  const [data, setData] = useState<OverviewResponse | null>(null);
  const [health, setHealth] = useState<BackendHealthSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<ApiError | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [overviewRes, healthRes] = await Promise.all([api.overview(), fetchBackendHealth()]);
      setData(overviewRes);
      setHealth(healthRes);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err
          : new ApiError(0, "UNKNOWN", "Failed to load overview metrics.", null),
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const backendReady = health?.ready?.database === "ok";

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-[#232C3D] pb-5">
        <div>
          <h1 className="text-xl font-semibold text-[#E6EDF7]">Overview</h1>
          <p className="mt-1 text-sm text-[#94A3B8]">
            SDK connectivity, 24-hour ingestion health, and top observed errors.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {health ? (
            <span
              className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-mono-code ${
                backendReady
                  ? "border-[#10B981]/40 bg-[#10B981]/10 text-[#6EE7B7]"
                  : "border-[#F59E0B]/40 bg-[#F59E0B]/10 text-[#FCD34D]"
              }`}
            >
              {backendReady ? (
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              {backendReady ? "API + DB READY" : "DB DEGRADED"}
            </span>
          ) : null}
          <Button variant="secondary" size="sm" onClick={() => void load()} disabled={loading}>
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} /> Refresh
          </Button>
        </div>
      </header>

      {loading ? <LoadingSkeleton rows={4} /> : null}
      {!loading && error ? (
        <ErrorState
          message={error.message}
          requestId={error.requestId}
          onRetry={() => void load()}
        />
      ) : null}

      {!loading && !error && data ? (
        <>
          <section
            aria-label="Key metrics"
            className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4"
          >
            <Card className="p-5">
              <p className="text-xs font-medium uppercase tracking-wider text-[#94A3B8]">
                Open Capsules
              </p>
              <p className="mt-2 text-2xl font-semibold font-mono-code text-[#E6EDF7]">
                {data.open_capsules_count}
              </p>
            </Card>
            <Card className="p-5">
              <p className="text-xs font-medium uppercase tracking-wider text-[#94A3B8]">
                Sessions (24h)
              </p>
              <p className="mt-2 text-2xl font-semibold font-mono-code text-[#E6EDF7]">
                {data.sessions_last_24h}
              </p>
            </Card>
            <Card className="p-5">
              <p className="text-xs font-medium uppercase tracking-wider text-[#94A3B8]">
                Rejected Events (24h)
              </p>
              <p
                className={`mt-2 text-2xl font-semibold font-mono-code ${
                  data.ingestion_rejected_last_24h > 0 ? "text-[#FCD34D]" : "text-[#E6EDF7]"
                }`}
              >
                {data.ingestion_rejected_last_24h}
              </p>
            </Card>
            <Card className="p-5">
              <p className="text-xs font-medium uppercase tracking-wider text-[#94A3B8]">
                Connected Projects
              </p>
              <p className="mt-2 text-2xl font-semibold font-mono-code text-[#E6EDF7]">
                {data.connected_projects_count} / {data.active_projects_count}
              </p>
            </Card>
          </section>

          <Card className="p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-[#E6EDF7]">Recent Bug Capsules</h2>
              <Link to="/capsules" className="text-xs text-[#60A5FA] hover:underline">
                View all capsules
              </Link>
            </div>
            {data.recent_capsules.length === 0 ? (
              <EmptyState
                title="No Bug Capsules yet"
                description="Open a session timeline to create your first structured investigation."
              />
            ) : (
              <ul className="divide-y divide-[#232C3D]">
                {data.recent_capsules.map((c) => (
                  <li key={c.id} className="flex items-center justify-between gap-3 py-2.5 text-xs">
                    <div className="flex items-center gap-2 min-w-0">
                      <Badge
                        label={c.severity.toUpperCase()}
                        tone={
                          c.severity === "critical" || c.severity === "high"
                            ? "error"
                            : c.severity === "medium"
                              ? "warning"
                              : "neutral"
                        }
                      />
                      <Link
                        to={`/capsules/${c.id}`}
                        className="font-medium text-[#E6EDF7] hover:text-[#60A5FA] truncate"
                      >
                        {c.title}
                      </Link>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <Badge label={c.status} tone="info" />
                      <span className="text-[#64748B]">{formatRelativeTime(c.created_at)}</span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <Card className="p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-[#E6EDF7] flex items-center gap-2">
                  <FolderKanban className="h-4 w-4 text-[#3B82F6]" aria-hidden="true" />
                  Project Connectivity
                </h2>
                <Link to="/projects" className="text-xs text-[#60A5FA] hover:underline">
                  Manage projects
                </Link>
              </div>
              {data.projects_health.length === 0 ? (
                <EmptyState
                  title="No projects yet"
                  description="Create your first project to issue an SDK write key and start receiving sessions."
                  action={
                    <Link to="/projects">
                      <Button size="sm">Create project</Button>
                    </Link>
                  }
                />
              ) : (
                <ul className="divide-y divide-[#232C3D]">
                  {data.projects_health.map((proj) => (
                    <li
                      key={proj.id}
                      className="flex items-center justify-between gap-3 py-2.5 text-xs"
                    >
                      <div className="min-w-0">
                        <Link
                          to={`/projects/${proj.id}`}
                          className="font-medium text-[#E6EDF7] hover:text-[#60A5FA] truncate block"
                        >
                          {proj.name}
                        </Link>
                        <div className="mt-0.5 flex items-center gap-2">
                          <Badge label={proj.environment} tone="neutral" />
                          <span className="text-[#64748B]">
                            Last event: {formatRelativeTime(proj.last_event_at)}
                          </span>
                        </div>
                      </div>
                      <Badge
                        label={proj.connected ? "Connected" : "No recent events"}
                        tone={proj.connected ? "success" : "warning"}
                      />
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            <Card className="p-5 space-y-4">
              <h2 className="text-sm font-semibold text-[#E6EDF7] flex items-center gap-2">
                <Activity className="h-4 w-4 text-[#EF4444]" aria-hidden="true" />
                Top Error Types (24h)
              </h2>
              {data.top_error_types.length === 0 ? (
                <EmptyState
                  title="No errors captured in the last 24h"
                  description="Once an instrumented app reports console, window, or promise errors, counts appear here."
                />
              ) : (
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[#232C3D] text-[#64748B]">
                    <tr>
                      <th className="py-2 font-medium">Error</th>
                      <th className="py-2 font-medium">Source</th>
                      <th className="py-2 font-medium text-right">Count</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#232C3D]/70">
                    {data.top_error_types.map((item) => (
                      <tr key={`${item.event_type}:${item.error_type}`}>
                        <td className="py-2 font-mono-code text-[#FCA5A5]">{item.error_type}</td>
                        <td className="py-2 font-mono-code text-[#94A3B8]">{item.event_type}</td>
                        <td className="py-2 font-mono-code text-right text-[#E6EDF7]">
                          {item.count}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Card>
          </div>
        </>
      ) : null}
    </div>
  );
}
