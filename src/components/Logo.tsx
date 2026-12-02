import { env } from "@/env";

export function Logo({ size = 32, withWord = false }: { size?: number; withWord?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2.5">
      <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
        <defs>
          <linearGradient id="nv-g" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#a48bff" />
            <stop offset="1" stopColor="#6a4dff" />
          </linearGradient>
        </defs>
        <rect width="64" height="64" rx="18" fill="url(#nv-g)" />
        <path d="M20 45V19h4.6l15 17.6V19H44v26h-4.6l-15-17.6V45z" fill="#fff" />
      </svg>
      {withWord && <span className="text-lg font-bold tracking-tight">{env.appName}</span>}
    </span>
  );
}
