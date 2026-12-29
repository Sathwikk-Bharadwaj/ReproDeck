import { useState } from "react";
import { NavLink, Outlet } from "react-router-dom";
import {
  Activity,
  FolderKanban,
  Layers,
  LogOut,
  Menu,
  Settings,
  ShieldCheck,
  Terminal,
  X,
} from "lucide-react";
import { useAuth } from "../../features/auth/AuthContext";
import { Button } from "../ui/Button";

const ACTIVE_NAV = [
  { to: "/", label: "Overview", icon: Activity, end: true },
  { to: "/projects", label: "Projects", icon: FolderKanban, end: false },
  { to: "/sessions", label: "Sessions", icon: Terminal, end: false },
  { to: "/settings", label: "Settings", icon: Settings, end: false },
] as const;

export function AppShell() {
  const { auth, logout } = useAuth();
  const [drawerOpen, setDrawerOpen] = useState(false);

  const navContent = (
    <>
      <div className="flex items-center justify-between px-2">
        <div className="flex items-center gap-2.5">
          <div className="h-8 w-8 rounded-md bg-[#3B82F6]/15 border border-[#3B82F6]/40 flex items-center justify-center text-[#3B82F6] font-mono-code text-xs font-semibold">
            RD
          </div>
          <div>
            <p className="text-sm font-semibold tracking-tight text-[#E6EDF7]">ReproDeck</p>
            <p className="text-[11px] text-[#64748B] truncate max-w-[140px]">
              {auth?.workspaces[0]?.name ?? "Workspace"}
            </p>
          </div>
        </div>
        <button
          type="button"
          aria-label="Close navigation"
          onClick={() => setDrawerOpen(false)}
          className="lg:hidden rounded p-1 text-[#94A3B8] hover:text-[#E6EDF7]"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      <nav aria-label="Primary navigation" className="flex flex-col gap-1">
        {ACTIVE_NAV.map(({ to, label, icon: Icon, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            onClick={() => setDrawerOpen(false)}
            className={({ isActive }) =>
              `flex items-center gap-2.5 rounded-md px-3 py-2 text-sm font-medium transition-colors ${
                isActive
                  ? "bg-[#171E2B] text-[#E6EDF7] border border-[#232C3D]"
                  : "text-[#94A3B8] hover:text-[#E6EDF7] hover:bg-[#171E2B]/60 border border-transparent"
              }`
            }
          >
            <Icon className="h-4 w-4" aria-hidden="true" />
            {label}
          </NavLink>
        ))}

        <div
          aria-disabled="true"
          className="flex items-center justify-between rounded-md px-3 py-2 text-sm text-[#64748B] cursor-default"
        >
          <span className="flex items-center gap-2.5">
            <Layers className="h-4 w-4" aria-hidden="true" />
            Bug Capsules
          </span>
          <span className="text-[10px] font-mono-code border border-[#232C3D] rounded px-1.5 py-0.5">
            Phase 6
          </span>
        </div>
      </nav>

      <div className="mt-auto space-y-3">
        <div className="flex items-start gap-2 rounded-md border border-[#232C3D] bg-[#0B0E14] p-3 text-xs text-[#94A3B8]">
          <ShieldCheck className="h-4 w-4 text-[#10B981] shrink-0 mt-0.5" aria-hidden="true" />
          <p>Privacy-first: no passwords, cookies, headers, or bodies captured by default.</p>
        </div>
        <div className="flex items-center justify-between gap-2 border-t border-[#232C3D] pt-3 px-1">
          <div className="min-w-0">
            <p className="truncate text-xs font-medium text-[#E6EDF7]">
              {auth?.user.display_name}
            </p>
            <p className="truncate text-[11px] text-[#64748B]">{auth?.user.email}</p>
          </div>
          <Button
            variant="ghost"
            size="sm"
            aria-label="Sign out"
            onClick={() => void logout()}
          >
            <LogOut className="h-4 w-4" aria-hidden="true" />
          </Button>
        </div>
      </div>
    </>
  );

  return (
    <div className="min-h-screen bg-[#0B0E14] text-[#E6EDF7] flex">
      <aside className="hidden lg:flex w-64 shrink-0 flex-col gap-6 border-r border-[#232C3D] bg-[#111620] p-4">
        {navContent}
      </aside>

      {drawerOpen ? (
        <div
          className="fixed inset-0 z-40 flex lg:hidden bg-black/70"
          onClick={() => setDrawerOpen(false)}
        >
          <aside
            className="flex w-64 flex-col gap-6 border-r border-[#232C3D] bg-[#111620] p-4"
            onClick={(e) => e.stopPropagation()}
          >
            {navContent}
          </aside>
        </div>
      ) : null}

      <div className="flex-1 min-w-0 flex flex-col">
        <header className="lg:hidden flex items-center justify-between border-b border-[#232C3D] bg-[#111620] px-4 py-3">
          <button
            type="button"
            aria-label="Open navigation"
            onClick={() => setDrawerOpen(true)}
            className="rounded p-1.5 text-[#94A3B8] hover:bg-[#171E2B] hover:text-[#E6EDF7]"
          >
            <Menu className="h-5 w-5" aria-hidden="true" />
          </button>
          <span className="text-sm font-semibold">ReproDeck</span>
          <span className="w-8" />
        </header>

        <main className="flex-1 p-5 md:p-8 max-w-7xl w-full mx-auto">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
