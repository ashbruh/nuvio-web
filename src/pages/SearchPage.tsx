import { Clock, Search, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router";
import { PosterCard, Row } from "@/components/media";
import { EmptyState, IconButton, Spinner } from "@/components/ui";
import { useSearch } from "@/hooks/addons";
import { readJson, writeJson } from "@/lib/storage";
import { useSync, watchedKey } from "@/stores/sync";

const HISTORY_KEY = "searchHistory";

export default function SearchPage() {
  const [params, setParams] = useSearchParams();
  const [input, setInput] = useState(params.get("q") || "");
  const [query, setQuery] = useState(params.get("q") || "");
  const [history, setHistory] = useState<string[]>(() => readJson(HISTORY_KEY, []));
  const inputRef = useRef<HTMLInputElement>(null);
  const watched = useSync((s) => s.watched);

  useEffect(() => {
    const timer = setTimeout(() => {
      const q = input.trim();
      setQuery(q);
      setParams(q ? { q } : {}, { replace: true });
    }, 350);
    return () => clearTimeout(timer);
  }, [input, setParams]);

  useEffect(() => {
    if (query.length < 3) return;
    const timer = setTimeout(() => {
      setHistory((h) => {
        const next = [query, ...h.filter((x) => x.toLowerCase() !== query.toLowerCase())].slice(0, 10);
        writeJson(HISTORY_KEY, next);
        return next;
      });
    }, 1500);
    return () => clearTimeout(timer);
  }, [query]);

  const { groups, hasSearchCatalogs } = useSearch(query);
  const withResults = groups.filter((g) => g.items.length > 0);
  const anyLoading = groups.some((g) => g.loading);

  return (
    <div className="animate-fade-in">
      <div className="safe-top sticky top-0 z-20 bg-bg/85 px-[var(--page-x)] pt-5 pb-4 backdrop-blur-xl lg:pt-10">
        <div className="relative mx-auto max-w-3xl">
          <Search size={20} className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-faint" />
          <input
            ref={inputRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            autoFocus
            type="search"
            enterKeyHint="search"
            placeholder="Movies, shows, anime…"
            className="h-14 w-full rounded-2xl border border-line-strong bg-white/6 pr-12 pl-12 text-[17px] outline-none transition-colors placeholder:text-faint focus:border-accent focus:bg-white/8"
          />
          {input && (
            <IconButton label="Clear" size="sm" className="absolute top-1/2 right-3 -translate-y-1/2" onClick={() => { setInput(""); inputRef.current?.focus(); }}>
              <X size={18} />
            </IconButton>
          )}
        </div>
      </div>

      {!query ? (
        history.length > 0 ? (
          <div className="mx-auto max-w-3xl px-[var(--page-x)] pt-4">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-muted">Recent searches</h2>
              <button className="text-xs text-faint hover:text-fg" onClick={() => { setHistory([]); writeJson(HISTORY_KEY, []); }}>
                Clear
              </button>
            </div>
            <div className="flex flex-wrap gap-2">
              {history.map((h) => (
                <button key={h} onClick={() => setInput(h)} className="inline-flex h-10 items-center gap-2 rounded-full bg-white/6 px-4 text-sm hover:bg-white/12">
                  <Clock size={14} className="text-faint" />
                  {h}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <EmptyState icon={<Search size={28} />} title="Find something to watch" body="Search across every catalog from your installed addons." />
        )
      ) : !hasSearchCatalogs ? (
        <EmptyState title="Search isn't available" body="None of your addons support search. Install a catalog addon like Cinemeta." />
      ) : query.length < 2 ? null : withResults.length === 0 && anyLoading ? (
        <div className="grid place-items-center py-20 text-muted">
          <Spinner />
        </div>
      ) : withResults.length === 0 ? (
        <EmptyState title={`No results for “${query}”`} body="Try a different spelling or a shorter title." />
      ) : (
        <div className="space-y-8 pt-2 pb-8">
          {withResults.map((group) => (
            <Row key={group.key} title={group.title}>
              {group.items.map((item) => (
                <PosterCard key={item.id} item={item} watched={Boolean(watched[watchedKey(item.id)])} className="snap-start" />
              ))}
            </Row>
          ))}
          {anyLoading && (
            <div className="flex justify-center text-muted">
              <Spinner size={20} />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
