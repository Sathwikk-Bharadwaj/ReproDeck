import { useEffect, type ReactNode } from "react";
import { X } from "lucide-react";

export interface ModalProps {
  open: boolean;
  title: string;
  description?: string;
  onClose: () => void;
  children: ReactNode;
}

export function Modal({ open, title, description, onClose, children }: ModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="modal-title"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg rounded-lg border border-[#232C3D] bg-[#111620] p-6 shadow-2xl"
      >
        <div className="flex items-start justify-between gap-4 border-b border-[#232C3D] pb-4">
          <div>
            <h2 id="modal-title" className="text-base font-semibold text-[#E6EDF7]">
              {title}
            </h2>
            {description ? <p className="mt-1 text-xs text-[#94A3B8]">{description}</p> : null}
          </div>
          <button
            type="button"
            aria-label="Close dialog"
            onClick={onClose}
            className="rounded p-1 text-[#94A3B8] hover:bg-[#171E2B] hover:text-[#E6EDF7] focus:outline-none focus:ring-2 focus:ring-[#3B82F6]/60"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
        <div className="mt-4">{children}</div>
      </div>
    </div>
  );
}
