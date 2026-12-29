import type { ReactNode } from "react";
import { AlertCircle, AlertTriangle, Inbox } from "lucide-react";
import { Button } from "./Button";

export function LoadingSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div aria-busy="true" aria-label="Loading" className="space-y-2.5">
      {Array.from({ length: rows }).map((_, i) => (
        <div
          key={i}
          className="h-12 w-full rounded-md border border-[#232C3D] bg-[#111620] animate-pulse"
        />
      ))}
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="rounded-lg border border-dashed border-[#232C3D] bg-[#111620]/60 px-6 py-10 text-center">
      <Inbox className="mx-auto h-7 w-7 text-[#64748B]" aria-hidden="true" />
      <h3 className="mt-3 text-sm font-semibold text-[#E6EDF7]">{title}</h3>
      <p className="mx-auto mt-1 max-w-md text-xs text-[#94A3B8]">{description}</p>
      {action ? <div className="mt-4 flex justify-center">{action}</div> : null}
    </div>
  );
}

export function ErrorState({
  message,
  requestId,
  onRetry,
}: {
  message: string;
  requestId?: string | null;
  onRetry?: () => void;
}) {
  return (
    <div
      role="alert"
      className="rounded-lg border border-[#EF4444]/40 bg-[#EF4444]/10 p-4 text-sm text-[#FCA5A5]"
    >
      <div className="flex items-start gap-2.5">
        <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
        <div className="flex-1 space-y-1">
          <p className="font-medium">{message}</p>
          {requestId ? (
            <p className="text-[11px] font-mono-code text-[#FCA5A5]/80">Request ID: {requestId}</p>
          ) : null}
        </div>
        {onRetry ? (
          <Button variant="secondary" size="sm" onClick={onRetry}>
            Retry
          </Button>
        ) : null}
      </div>
    </div>
  );
}

export function PartialBanner({ title, reasons }: { title: string; reasons: string[] }) {
  return (
    <div
      role="status"
      className="rounded-lg border border-[#F59E0B]/40 bg-[#F59E0B]/10 p-3.5 text-xs text-[#FCD34D]"
    >
      <div className="flex items-start gap-2">
        <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
        <div>
          <p className="font-semibold">{title}</p>
          {reasons.length > 0 ? (
            <ul className="mt-1 list-disc list-inside space-y-0.5 text-[#FCD34D]/90">
              {reasons.map((r) => (
                <li key={r}>{r}</li>
              ))}
            </ul>
          ) : null}
        </div>
      </div>
    </div>
  );
}
