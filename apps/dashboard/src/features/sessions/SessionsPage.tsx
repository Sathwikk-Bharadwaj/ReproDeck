import { useCallback, useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { RefreshCw } from "lucide-react";
import { api, ApiError } from "../../lib/api";
import { formatDuration, formatRelativeTime } from "../../lib/format";
import type { ProjectOut, SessionOut } from "../../types/api";
import { Badge, CompletenessBadge } from "../../components/ui/Badge";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Input";
import { EmptyState, ErrorState, LoadingSkeleton } from "../../components/ui/States";

export function SessionsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [projects, setProjects] = useState<ProjectOut[]>([]);
  const [sessions, setSessions] = useState<SessionOut[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);

  const selectedProjectId = searchParams.get("project") ?? "";

  useEffect(() => {
    void (async () => {
      try {
        const list = await api.listProjects(false);
        setProjects(list);
        if (!selectedProjectId && list[0]) {
          setSearchParams({ project: list[0].id }, { replace: true });
        } else if (list.length === 0) {
          setLoading(false);
        }
      } catch (err) {
        setError(
          err instanceof ApiError
            ? err
            : new ApiError(0, "UNKNOWN", "Failed to load projects.", null),
        );
        setLoading(false);
      }
    })();
  }, [selectedProjectId, setSearchParams]);

  const loadSessions = useCallback(
    async (cursor?: string) => {
      if (!selectedProjectId) return;
      if (cursor) setLoadingMore(true);
      else setLoading(true);
      setError(null);
      try {
        const page = await api.listSessions(selectedProjectId, { limit: 25, cursor });
        setSessions((prev) => (cursor ? [...prev, ...page.items] : page.items));
        setNextCursor(page.next_cursor);
        setHasMore(page.has_more);
      } catch (err) {
        setError(
          err instanceof ApiError
            ? err
            : new ApiError(0, "UNKNOWN", "Failed to load sessions.", null),
        );
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [selectedProjectId],
  );

  useEffect(() => {
    if (selectedProjectId) void loadSessions();
  }, [selectedProjectId, loadSessions]);

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-[#232C3D] pb-5">
        <div>
          <h1 className="text-xl font-semibold text-[#E6EDF7]">Sessions</h1>
          <p className="mt-1 text-sm text-[#94A3B8]">
            Browse captured browser sessions and open chronological investigation timelines.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {projects.length > 0 ? (
            <select
              aria-label="Select project"
              value={selectedProjectId}
              onChange={(e) => setSearchParams({ project: e.target.value })}
              className="rounded-md border border-[#232C3D] bg-[#111620] px-3 py-1.5 text-xs text-[#E6EDF7]"
            >
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.environment})
                </option>
              ))}
            </select>
          ) : null}
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void loadSessions()}
            disabled={!selectedProjectId || loading}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} /> Refresh
          </Button>
        </div>
      </header>

      {loading ? <LoadingSkeleton rows={4} /> : null}
      {!loading && error ? (
        <ErrorState
          message={error.message}
          requestId={error.requestId}
          onRetry={() => void loadSessions()}
        />
      ) : null}

      {!loading && !error && projects.length === 0 ? (
        <EmptyState
          title="Create a project first"
          description="Sessions are grouped under a project and its scoped SDK write key."
          action={
            <Link to="/projects">
              <Button size="sm">Go to Projects</Button>
            </Link>
          }
        />
      ) : null}

      {!loading && !error && projects.length > 0 && sessions.length === 0 ? (
        <EmptyState
          title="No sessions ingested yet"
          description="Install @reprodeck/browser in your app (or open apps/sample-app on port 5174) and trigger an event batch."
        />
      ) : null}

      {!loading && !error && sessions.length > 0 ? (
        <Card className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#232C3D] bg-[#0B0E14]/60 text-[#64748B]">
              <tr>
                <th className="px-4 py-2.5 font-medium">Session</th>
                <th className="px-4 py-2.5 font-medium">Route</th>
                <th className="px-4 py-2.5 font-medium">Events</th>
                <th className="px-4 py-2.5 font-medium">Errors</th>
                <th className="px-4 py-2.5 font-medium">Duration</th>
                <th className="px-4 py-2.5 font-medium">Capture</th>
                <th className="px-4 py-2.5 font-medium text-right">Last event</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#232C3D]">
              {sessions.map((s) => (
                <tr key={s.id} className="hover:bg-[#171E2B]/60">
                  <td className="px-4 py-3">
                    <Link
                      to={`/sessions/${s.id}`}
                      className="font-mono-code text-[#60A5FA] hover:underline"
                    >
                      {s.client_session_id}
                    </Link>
                  </td>
                  <td className="px-4 py-3 font-mono-code text-[#CBD5E1]">
                    {s.route_summary ?? "—"}
                  </td>
                  <td className="px-4 py-3 font-mono-code text-[#E6EDF7]">{s.event_count}</td>
                  <td className="px-4 py-3">
                    {s.error_count > 0 ? (
                      <Badge label={`${s.error_count} error`} tone="error" />
                    ) : (
                      <span className="text-[#64748B]">0</span>
                    )}
                  </td>
                  <td className="px-4 py-3 font-mono-code text-[#94A3B8]">
                    {formatDuration(s.started_at, s.last_event_at)}
                  </td>
                  <td className="px-4 py-3">
                    <CompletenessBadge status={s.completeness_status} />
                  </td>
                  <td className="px-4 py-3 text-right text-[#94A3B8]">
                    {formatRelativeTime(s.last_event_at)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {hasMore && nextCursor ? (
            <div className="border-t border-[#232C3D] p-3 text-center">
              <Button
                variant="secondary"
                size="sm"
                disabled={loadingMore}
                onClick={() => void loadSessions(nextCursor)}
              >
                {loadingMore ? "Loading..." : "Load more sessions"}
              </Button>
            </div>
          ) : null}
        </Card>
      ) : null}
    </div>
  );
}
