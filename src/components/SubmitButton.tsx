"use client";
import { useFormStatus } from "react-dom";

/** A submit button that shows it's working (when scripts run) and still submits when they don't. */
export function SubmitButton({ children, className = "btn btn-block", disabled = false }: { children: React.ReactNode; className?: string; disabled?: boolean }) {
  const { pending } = useFormStatus();
  return (
    <button className={className} disabled={pending || disabled} aria-busy={pending}>
      {children}
    </button>
  );
}
