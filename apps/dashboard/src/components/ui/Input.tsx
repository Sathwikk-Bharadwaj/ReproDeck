import type { InputHTMLAttributes, ReactNode } from "react";

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
  hint?: string;
  error?: string | null;
}

export function Input({ label, hint, error, id, className = "", ...props }: InputProps) {
  const inputId = id ?? `input-${label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
  return (
    <div className="space-y-1.5">
      <label htmlFor={inputId} className="block text-xs font-medium text-[#CBD5E1]">
        {label}
      </label>
      <input
        id={inputId}
        aria-invalid={error ? "true" : undefined}
        className={`w-full rounded-md border bg-[#0B0E14] px-3 py-2 text-sm text-[#E6EDF7] placeholder-[#64748B] focus:outline-none focus:ring-2 focus:ring-[#3B82F6]/60 ${
          error ? "border-[#EF4444]" : "border-[#232C3D]"
        } ${className}`}
        {...props}
      />
      {error ? (
        <p role="alert" className="text-xs text-[#FCA5A5]">
          {error}
        </p>
      ) : hint ? (
        <p className="text-xs text-[#64748B]">{hint}</p>
      ) : null}
    </div>
  );
}

export function Card({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={`rounded-lg border border-[#232C3D] bg-[#111620] ${className}`}>
      {children}
    </div>
  );
}
