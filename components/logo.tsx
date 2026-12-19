import { LockKeyhole } from "lucide-react";
import { cn } from "@/lib/utils";

export function Logo({ onPrimary = false }: { onPrimary?: boolean }) {
  return (
    <span className="flex items-center gap-2.5">
      <span
        className={cn(
          "flex size-10 items-center justify-center rounded-xl text-white",
          onPrimary ? "bg-white/20" : "bg-primary",
        )}
      >
        <LockKeyhole className="size-5" aria-hidden />
      </span>
      <strong className="text-xl font-extrabold">Lokso</strong>
    </span>
  );
}
