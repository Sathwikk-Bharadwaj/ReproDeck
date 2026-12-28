import { useCallback, useEffect, useState } from "react";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Database,
  FolderKanban,
  Layers,
  RefreshCw,
  Settings,
  ShieldCheck,
  Terminal,
  XCircle,
} from "lucide-react";
import { fetchBackendHealth, type BackendHealthSnapshot } from "../lib/health";

type LoadState = "loading" | "loaded";

interface NavItem {
  label: string;
  phase: string | null;
  icon: typeof Activity;
  active?: boolean;
}

const NAV_ITEMS: readonly NavItem[] = [
  { label: "Overview", phase: null, icon: Activity, active: true },
  { label: "Projects", phase: "Phase 5", icon: FolderKanban },
  { label: "Sessions", phase: "Phase 5", icon: Terminal },
  { label: "Bug Capsules", phase: "Phase 6", icon: Layers },
  { label: "Settings", phase: "Phase 5", icon: Settings },
];

export function App() {
  const [state, setState] = useState<LoadState>("loading");
  const [snapshot, setSnapshot] = useState<BackendHealthSnapshot | null>(null);

  const runHealthCheck = useCallback(async (signal?: AbortSignal) => {
    setState("loading");
    try {
      const result = await fetchBackendHealth(signal);
      setSnapshot(result);
      setState("loaded");
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        return;
      }
      setState("loaded");
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void runHealthCheck(controller.signal);
    return () => controller.abort();
  }, [runHealthCheck]);

  const apiHealthy = snapshot?.live?.status === "ok";
  const dbReady = snapshot?.ready?.database === "ok";

  return (
    <div className="min-h-screen bg-[#0B0E14] text-[#E6EDF7] flex flex-col md:flex-row">
      <aside
        aria-label="Primary navigation"
        className="w-full md:w-64 shrink-0 border-b md:border-b-0 md:border-r border-[#232C3D] bg-[#111620] p-4 flex flex-col gap-6"
      >
        <div className="flex items-center gap-2.5 px-2">
          <div className="h-8 w-8 rounded-md bg-[#3B82F6]/15 border border-[#3B82F6]/40 flex items-center justify-center text-[#3B82F6] font-mono-code text-xs font-semibold">
            RD
          </div>
          <div>
            <p className="text-sm font-semibold tracking-tight text-[#E6EDF7]">ReproDeck</p>
            <p className="text-[11px] text-[#64748B]">Phase 1 · Foundations</p>
          </div>
        </div>

        <nav className="flex flex-row md:flex-col gap-1 overflow-x-auto">
          {NAV_ITEMS.map(({ label, phase, icon: Icon, active }) =>
            active ? (
              <div
                key={label}
                aria-current="page"
                className="flex items-center justify-between gap-2 rounded-md px-3 py-2 text-sm font-medium bg-[#171E2B] text-[#E6EDF7] border border-[#232C3D] whitespace-nowrap"
              >
                <span className="flex items-center gap-2">
                  <Icon className="h-4 w-4 text-[#3B82F6]" aria-hidden="true" />
                  {label}
                </span>
              </div>
            ) : (
              <div
                key={label}
                aria-disabled="true"
                className="flex items-center justify-between gap-2 rounded-md px-3 py-2 text-sm text-[#64748B] whitespace-nowrap cursor-default"
              >
                <span className="flex items-center gap-2">
                  <Icon className="h-4 w-4" aria-hidden="true" />
                  {label}
                </span>
                {phase ? (
                  <span className="text-[10px] font-mono-code uppercase tracking-wide border border-[#232C3D] rounded px-1.5 py-0.5 text-[#64748B]">
                    {phase}
                  </span>
                ) : null}
              </div>
            ),
          )}
        </nav>

        <div className="mt-auto hidden md:flex items-start gap-2 rounded-md border border-[#232C3D] bg-[#0B0E14] p-3 text-xs text-[#94A3B8]">
          <ShieldCheck className="h-4 w-4 text-[#10B981] shrink-0 mt-0.5" aria-hidden="true" />
          <p>Privacy-first defaults active. No passwords, cookies, headers, or bodies captured.</p>
        </div>
      </aside>

      <main className="flex-1 p-6 md:p-10 max-w-4xl">
        <header className="flex flex-wrap items-start justify-between gap-4 border-b border-[#232C3D] pb-6">
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-[#E6EDF7]">
              System Foundations Check
            </h1>
            <p className="mt-1 text-sm text-[#94A3B8]">
              Live connectivity between the React dashboard shell, FastAPI backend, and PostgreSQL.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void runHealthCheck()}
            disabled={state === "loading"}
            className="inline-flex items-center gap-2 rounded-md bg-[#3B82F6] px-3.5 py-2 text-sm font-medium text-white hover:bg-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#3B82F6]/60 disabled:opacity-60 disabled:cursor-not-allowed transition-colors"
          >
            <RefreshCw
              className={`h-4 w-4 ${state === "loading" ? "animate-spin" : ""}`}
              aria-hidden="true"
            />
            {state === "loading" ? "Checking..." : "Retry check"}
          </button>
        </header>

        <section
          aria-label="Service health status"
          className="mt-6 grid grid-cols-1 sm:grid-cols-2 gap-4"
        >
          <article className="rounded-lg border border-[#232C3D] bg-[#111620] p-5">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-2 text-xs font-medium uppercase tracking-wider text-[#94A3B8]">
                <Activity className="h-4 w-4" aria-hidden="true" />
                Backend API (Liveness)
              </span>
              {state === "loading" ? (
                <span className="text-xs font-mono-code text-[#94A3B8]">LOADING</span>
              ) : apiHealthy ? (
                <span className="inline-flex items-center gap-1 text-xs font-mono-code text-[#10B981]">
                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                  OK
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-xs font-mono-code text-[#EF4444]">
                  <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                  UNREACHABLE
                </span>
              )}
            </div>
            <p className="mt-3 text-sm text-[#E6EDF7] font-mono-code break-all">
              {snapshot?.apiBaseUrl ?? "http://localhost:8000"}/api/v1/health/live
            </p>
            <p className="mt-2 text-xs text-[#94A3B8]">
              {state === "loading"
                ? "Contacting FastAPI process..."
                : apiHealthy
                  ? `Service: ${snapshot?.live?.service} · Checked ${snapshot?.live?.timestamp}`
                  : (snapshot?.errorMessage ?? "Backend did not respond.")}
            </p>
          </article>

          <article className="rounded-lg border border-[#232C3D] bg-[#111620] p-5">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-2 text-xs font-medium uppercase tracking-wider text-[#94A3B8]">
                <Database className="h-4 w-4" aria-hidden="true" />
                PostgreSQL (Readiness)
              </span>
              {state === "loading" ? (
                <span className="text-xs font-mono-code text-[#94A3B8]">LOADING</span>
              ) : dbReady ? (
                <span className="inline-flex items-center gap-1 text-xs font-mono-code text-[#10B981]">
                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                  READY
                </span>
              ) : snapshot?.ready ? (
                <span className="inline-flex items-center gap-1 text-xs font-mono-code text-[#F59E0B]">
                  <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                  DEGRADED
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-xs font-mono-code text-[#EF4444]">
                  <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                  UNKNOWN
                </span>
              )}
            </div>
            <p className="mt-3 text-sm text-[#E6EDF7] font-mono-code break-all">
              {snapshot?.apiBaseUrl ?? "http://localhost:8000"}/api/v1/health/ready
            </p>
            <p className="mt-2 text-xs text-[#94A3B8]">
              {state === "loading"
                ? "Verifying database connectivity..."
                : dbReady
                  ? "Database connection succeeded."
                  : snapshot?.ready?.reason
                    ? `Database unavailable (${snapshot.ready.reason}). Start Postgres with docker compose up -d.`
                    : "Waiting for backend API to respond."}
            </p>
          </article>
        </section>

        <section className="mt-6 rounded-lg border border-[#232C3D] bg-[#111620] p-5">
          <h2 className="text-sm font-semibold text-[#E6EDF7]">Current Milestone Scope</h2>
          <p className="mt-2 text-sm text-[#94A3B8]">
            Authentication, project management, SDK event collection, session timelines, and Bug
            Capsules are not yet implemented. Those views will replace the disabled navigation
            entries in Phases 2 through 6 without placeholder data.
          </p>
        </section>
      </main>
    </div>
  );
}
