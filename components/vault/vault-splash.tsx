import { Lock } from "lucide-react";
import { Button } from "@/components/ui/button";

export function VaultSplash({ onLock }: { onLock?: () => void }) {
  return (
    <main className="vault-splash relative grid min-h-dvh place-items-center px-5 py-20 text-center">
      {onLock && (
        <Button variant="outline" className="absolute top-4 right-4" onClick={onLock}>
          <Lock aria-hidden /> Lock
        </Button>
      )}
      <div className="grid justify-items-center" role="status">
        <svg aria-hidden="true" viewBox="0 0 180 180" className="size-40 text-primary sm:size-48">
          <circle cx="90" cy="90" r="86" className="fill-none stroke-violet-200/60" />
          <circle cx="90" cy="90" r="69" className="fill-secondary stroke-white" strokeWidth="2" />
          <path
            className="vault-shackle"
            d="M68 94V66a22 22 0 0 1 44 0v13"
            fill="none" stroke="currentColor" strokeWidth="9" strokeLinecap="round"
          />
          <rect x="52" y="75" width="76" height="62" rx="16" fill="currentColor" />
          <circle cx="90" cy="105" r="10" className="fill-violet-950" />
          <g
            className="vault-key stroke-amber-400 drop-shadow-sm"
            fill="none"
            strokeWidth="6"
            strokeLinecap="round"
          >
            <path d="M90 105h39m-27 0v9m11-9v6" />
            <circle cx="140" cy="105" r="11" />
          </g>
        </svg>
        <strong className="mt-4 text-3xl font-extrabold tracking-tight">Lokso</strong>
        <p className="mt-2 text-[15px] text-muted-foreground">Opening your vault…</p>
      </div>
    </main>
  );
}
