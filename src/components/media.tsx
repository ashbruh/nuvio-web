import clsx from "clsx";
import { Check, ChevronLeft, ChevronRight, Play, Star } from "lucide-react";
import { memo, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router";
import type { MetaPreview } from "@/lib/stremio/types";
import { Skeleton } from "./ui";

export const titleHref = (type: string, id: string) => `/title/${encodeURIComponent(type)}/${encodeURIComponent(id)}`;

export function Artwork({
  src,
  alt,
  className,
  fallback
}: {
  src?: string | null;
  alt: string;
  className?: string;
  fallback?: ReactNode;
}) {
  const [state, setState] = useState<"loading" | "ok" | "error">(src ? "loading" : "error");
  // Callers usually pass "absolute inset-0"; adding "relative" as well would let it win
  // and collapse the box to zero height, hiding the image.
  const positioned = /\b(absolute|fixed|sticky)\b/.test(className ?? "");
  return (
    <div className={clsx(!positioned && "relative", "overflow-hidden bg-elevated", className)}>
      {state !== "ok" && (
        <div className={clsx("absolute inset-0 grid place-items-center p-3 text-center", state === "loading" && "skeleton")}>
          {state === "error" &&
            (fallback ?? <span className="line-clamp-3 text-[13px] font-semibold text-muted">{alt}</span>)}
        </div>
      )}
      {src && state !== "error" && (
        <img
          src={src}
          alt={alt}
          loading="lazy"
          decoding="async"
          draggable={false}
          onLoad={() => setState("ok")}
          onError={() => setState("error")}
          className={clsx("absolute inset-0 size-full object-cover transition-opacity duration-500", state === "ok" ? "opacity-100" : "opacity-0")}
        />
      )}
    </div>
  );
}

export const PosterCard = memo(function PosterCard({
  item,
  progress,
  watched,
  className,
  fluid
}: {
  item: MetaPreview;
  progress?: number;
  watched?: boolean;
  className?: string;
  fluid?: boolean;
}) {
  const landscape = item.posterShape === "landscape";
  const square = item.posterShape === "square";
  return (
    <Link
      to={titleHref(item.type, item.id)}
      className={clsx("focus-card group block shrink-0 outline-none", !fluid && "w-[var(--poster-w)]", className)}
      title={item.name}
    >
      <div
        className={clsx(
          "relative overflow-hidden rounded-[var(--radius-card)] ring-1 ring-white/6 transition-[transform,box-shadow] duration-300 ease-[var(--ease-out-quint)] group-hover:-translate-y-1 group-hover:shadow-[0_18px_40px_-16px_rgb(0_0_0/0.9)] group-focus-visible:scale-[1.04]",
          landscape ? "aspect-video" : square ? "aspect-square" : "aspect-[2/3]"
        )}
      >
        <Artwork src={item.poster} alt={item.name} className="absolute inset-0" />
        <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent opacity-0 transition-opacity duration-300 group-hover:opacity-100" />
        {watched && (
          <span className="absolute top-2 right-2 grid size-6 place-items-center rounded-full bg-black/70 text-ok backdrop-blur">
            <Check size={14} strokeWidth={3} />
          </span>
        )}
        {item.imdbRating && Number(item.imdbRating) > 0 ? (
          <span className="absolute top-2 left-2 hidden items-center gap-1 rounded-full bg-black/65 px-2 py-0.5 text-[11px] font-semibold backdrop-blur group-hover:inline-flex">
            <Star size={11} className="fill-warn text-warn" />
            {Number(item.imdbRating).toFixed(1)}
          </span>
        ) : null}
        {progress != null && progress > 0 && (
          <div className="absolute inset-x-2 bottom-2 h-1 overflow-hidden rounded-full bg-white/25">
            <div className="h-full rounded-full bg-accent" style={{ width: `${Math.min(100, progress * 100)}%` }} />
          </div>
        )}
      </div>
      <div className="mt-2 px-0.5">
        <div className="truncate text-[13px] font-medium text-fg/90 sm:text-sm">{item.name}</div>
        {(item.releaseInfo || item.year) && (
          <div className="truncate text-xs text-faint">{String(item.releaseInfo || item.year)}</div>
        )}
      </div>
    </Link>
  );
});

export function WideCard({
  to,
  image,
  title,
  subtitle,
  progress,
  badge,
  actions
}: {
  to: string;
  image?: string | null;
  title: string;
  subtitle?: string;
  progress?: number;
  badge?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="group relative w-[var(--wide-w)] shrink-0">
      <Link to={to} className="focus-card block outline-none" title={title}>
        <div className="relative aspect-video overflow-hidden rounded-[var(--radius-card)] ring-1 ring-white/6 transition-transform duration-300 ease-[var(--ease-out-quint)] group-hover:-translate-y-1 group-focus-within:scale-[1.03]">
          <Artwork src={image} alt={title} className="absolute inset-0" />
          <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/10 to-transparent" />
          <span className="absolute top-1/2 left-1/2 grid size-12 -translate-x-1/2 -translate-y-1/2 scale-90 place-items-center rounded-full bg-white/90 text-black opacity-0 transition-all duration-300 group-hover:scale-100 group-hover:opacity-100">
            <Play size={20} className="ml-0.5 fill-black" />
          </span>
          {badge && <div className="absolute top-2 left-2">{badge}</div>}
          <div className="absolute inset-x-3 bottom-3">
            <div className="truncate text-sm font-semibold">{title}</div>
            {subtitle && <div className="truncate text-xs text-white/70">{subtitle}</div>}
            {progress != null && (
              <div className="mt-2 h-1 overflow-hidden rounded-full bg-white/25">
                <div className="h-full rounded-full bg-accent" style={{ width: `${Math.min(100, Math.max(2, progress * 100))}%` }} />
              </div>
            )}
          </div>
        </div>
      </Link>
      {actions && <div className="absolute top-2 right-2 opacity-100 transition-opacity sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100">{actions}</div>}
    </div>
  );
}

export function Row({
  title,
  action,
  children,
  loading,
  wide
}: {
  title: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  loading?: boolean;
  wide?: boolean;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const scrollBy = (dir: number) => {
    const el = scroller.current;
    if (el) el.scrollBy({ left: dir * el.clientWidth * 0.85, behavior: "smooth" });
  };
  return (
    <section className="group/row relative">
      <div className="mb-3 flex items-end justify-between gap-4 px-[var(--page-x)]">
        <h2 className="truncate text-[17px] font-semibold tracking-tight sm:text-xl">{title}</h2>
        {action}
      </div>
      <div className="relative">
        <div
          ref={scroller}
          className="no-scrollbar flex snap-x scroll-px-[var(--page-x)] gap-3 overflow-x-auto px-[var(--page-x)] pt-1 pb-3 sm:gap-4"
        >
          {loading
            ? Array.from({ length: 8 }, (_, i) => (
                <div key={i} className={clsx("shrink-0 snap-start", wide ? "w-[var(--wide-w)]" : "w-[var(--poster-w)]")}>
                  <Skeleton className={wide ? "aspect-video" : "aspect-[2/3]"} />
                  {!wide && <Skeleton className="mt-2 h-3 w-3/4 rounded-full" />}
                </div>
              ))
            : children}
        </div>
        <button
          aria-label="Scroll left"
          data-nav-skip
          tabIndex={-1}
          onClick={() => scrollBy(-1)}
          className="glass absolute top-[38%] left-2 hidden size-11 -translate-y-1/2 place-items-center rounded-full opacity-0 transition-opacity group-hover/row:opacity-100 [@media(hover:hover)]:grid"
        >
          <ChevronLeft />
        </button>
        <button
          aria-label="Scroll right"
          data-nav-skip
          tabIndex={-1}
          onClick={() => scrollBy(1)}
          className="glass absolute top-[38%] right-2 hidden size-11 -translate-y-1/2 place-items-center rounded-full opacity-0 transition-opacity group-hover/row:opacity-100 [@media(hover:hover)]:grid"
        >
          <ChevronRight />
        </button>
      </div>
    </section>
  );
}

export function PosterGrid({ children }: { children: ReactNode }) {
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(var(--poster-w),1fr))] gap-x-3 gap-y-6 sm:gap-x-4">
      {children}
    </div>
  );
}

export function PosterGridSkeleton({ count = 18 }: { count?: number }) {
  return (
    <PosterGrid>
      {Array.from({ length: count }, (_, i) => (
        <div key={i}>
          <Skeleton className="aspect-[2/3]" />
          <Skeleton className="mt-2 h-3 w-3/4 rounded-full" />
        </div>
      ))}
    </PosterGrid>
  );
}
