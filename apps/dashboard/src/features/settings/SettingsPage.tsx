import { useEffect, useState } from "react";
import { ShieldCheck } from "lucide-react";
import { fetchBackendHealth, type BackendHealthSnapshot } from "../../lib/health";
import { useAuth } from "../auth/AuthContext";
import { Badge } from "../../components/ui/Badge";
import { Card } from "../../components/ui/Input";

export function SettingsPage() {
  const { auth } = useAuth();
  const [health, setHealth] = useState<BackendHealthSnapshot | null>(null);

  useEffect(() => {
    void fetchBackendHealth().then(setHealth);
  }, []);

  return (
    <div className="space-y-6 max-w-3xl">
      <header className="border-b border-[#232C3D] pb-5">
        <h1 className="text-xl font-semibold text-[#E6EDF7]">Settings</h1>
        <p className="mt-1 text-sm text-[#94A3B8]">
          Workspace profile, privacy guarantees, and backend operational status.
        </p>
      </header>

      <Card className="p-5 space-y-3">
        <h2 className="text-sm font-semibold text-[#E6EDF7]">Account & Workspaces</h2>
        <div className="text-xs text-[#CBD5E1] space-y-1">
          <p>
            <span className="text-[#64748B]">Name:</span> {auth?.user.display_name}
          </p>
          <p>
            <span className="text-[#64748B]">Email:</span> {auth?.user.email}
          </p>
        </div>
        <div className="border-t border-[#232C3D] pt-3 space-y-2">
          {auth?.workspaces.map((ws) => (
            <div key={ws.id} className="flex items-center justify-between text-xs">
              <span className="font-medium text-[#E6EDF7]">{ws.name}</span>
              <Badge label={ws.role} tone="accent" />
            </div>
          ))}
        </div>
      </Card>

      <Card className="p-5 space-y-3">
        <h2 className="text-sm font-semibold text-[#E6EDF7] flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-[#10B981]" aria-hidden="true" />
          Privacy & Data Governance Defaults
        </h2>
        <ul className="list-disc list-inside text-xs text-[#94A3B8] space-y-1">
          <li>Inputs, passwords, payment fields, cookies, and web storage are excluded.</li>
          <li>Request/response headers and bodies are rejected server-side by schema.</li>
          <li>URL query strings and fragments are stripped on both SDK and backend.</li>
          <li>SDK write keys are stored as keyed HMAC-SHA256 hashes and shown once only.</li>
          <li>Session deletion is synchronous and audit-logged.</li>
        </ul>
      </Card>

      <Card className="p-5 space-y-2">
        <h2 className="text-sm font-semibold text-[#E6EDF7]">System Health</h2>
        <p className="text-xs font-mono-code text-[#94A3B8]">
          API: {health?.live?.status ?? "checking..."} · Database:{" "}
          {health?.ready?.database ?? "checking..."}
        </p>
      </Card>
    </div>
  );
}
