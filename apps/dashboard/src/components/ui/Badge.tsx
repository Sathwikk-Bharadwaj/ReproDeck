import {
  AlertOctagon,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  FileText,
  Globe,
  HelpCircle,
  MousePointerClick,
  TerminalSquare,
  ZapOff,
} from "lucide-react";

type BadgeTone = "neutral" | "info" | "success" | "warning" | "error" | "accent";

const TONE_CLASSES: Record<BadgeTone, string> = {
  neutral: "bg-[#171E2B] text-[#CBD5E1] border-[#232C3D]",
  info: "bg-[#38BDF8]/10 text-[#7DD3FC] border-[#38BDF8]/30",
  success: "bg-[#10B981]/10 text-[#6EE7B7] border-[#10B981]/30",
  warning: "bg-[#F59E0B]/10 text-[#FCD34D] border-[#F59E0B]/30",
  error: "bg-[#EF4444]/10 text-[#FCA5A5] border-[#EF4444]/30",
  accent: "bg-[#3B82F6]/10 text-[#93C5FD] border-[#3B82F6]/30",
};

export function Badge({
  tone = "neutral",
  label,
  className = "",
}: {
  tone?: BadgeTone;
  label: string;
  className?: string;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] font-mono-code font-medium whitespace-nowrap ${TONE_CLASSES[tone]} ${className}`}
    >
      {label}
    </span>
  );
}

export function CompletenessBadge({ status }: { status: string }) {
  if (status === "complete") {
    return (
      <span
        className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] font-mono-code ${TONE_CLASSES.success}`}
      >
        <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
        Complete
      </span>
    );
  }
  if (status === "partial") {
    return (
      <span
        className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] font-mono-code ${TONE_CLASSES.warning}`}
      >
        <AlertTriangle className="h-3 w-3" aria-hidden="true" />
        Partial
      </span>
    );
  }
  return (
    <span
      className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] font-mono-code ${TONE_CLASSES.neutral}`}
    >
      <HelpCircle className="h-3 w-3" aria-hidden="true" />
      Unknown
    </span>
  );
}

export function EventBadge({
  eventType,
  dataJson,
}: {
  eventType: string;
  dataJson?: Record<string, unknown>;
}) {
  switch (eventType) {
    case "page.view":
      return (
        <span
          className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] font-mono-code ${TONE_CLASSES.info}`}
        >
          <FileText className="h-3 w-3" aria-hidden="true" />
          PAGE
        </span>
      );
    case "route.change":
      return (
        <span
          className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] font-mono-code ${TONE_CLASSES.info}`}
        >
          <ArrowRight className="h-3 w-3" aria-hidden="true" />
          ROUTE
        </span>
      );
    case "interaction.click":
      return (
        <span
          className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] font-mono-code ${TONE_CLASSES.accent}`}
        >
          <MousePointerClick className="h-3 w-3" aria-hidden="true" />
          CLICK
        </span>
      );
    case "console.error":
      return (
        <span
          className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] font-mono-code ${TONE_CLASSES.error}`}
        >
          <TerminalSquare className="h-3 w-3" aria-hidden="true" />
          CONSOLE
        </span>
      );
    case "window.error":
      return (
        <span
          className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] font-mono-code ${TONE_CLASSES.error}`}
        >
          <AlertOctagon className="h-3 w-3" aria-hidden="true" />
          WINDOW
        </span>
      );
    case "promise.rejection":
      return (
        <span
          className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] font-mono-code ${TONE_CLASSES.error}`}
        >
          <ZapOff className="h-3 w-3" aria-hidden="true" />
          PROMISE
        </span>
      );
    case "network.completed": {
      const status = typeof dataJson?.status === "number" ? dataJson.status : 0;
      const tone: BadgeTone =
        status === 0 || status >= 500 ? "error" : status >= 400 ? "warning" : "success";
      return (
        <span
          className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] font-mono-code ${TONE_CLASSES[tone]}`}
        >
          <Globe className="h-3 w-3" aria-hidden="true" />
          NET {status || "ERR"}
        </span>
      );
    }
    default:
      return (
        <span
          className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] font-mono-code ${TONE_CLASSES.neutral}`}
        >
          <HelpCircle className="h-3 w-3" aria-hidden="true" />
          UNKNOWN
        </span>
      );
  }
}
