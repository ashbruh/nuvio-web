import clsx from "clsx";
import { ArrowDown, ArrowLeft, ArrowUp, FolderOpen } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router";
import { PageHeader } from "@/components/AppShell";
import { Button, IconButton, Spinner, Toggle } from "@/components/ui";
import { toast, toastError } from "@/components/toast";
import { typeLabel, useInstalledAddons } from "@/hooks/addons";
import { catalogShowsOnHome } from "@/lib/stremio/client";
import { saveHome, useSync, type HomeItem } from "@/stores/sync";

type Entry = HomeItem & { label: string; source: string };

export default function HomeLayoutPage() {
  const addons = useInstalledAddons();
  const home = useSync((s) => s.home);
  const collections = useSync((s) => s.collections);
  const navigate = useNavigate();
  const loading = addons.some((a) => a.status === "loading");

  const initial = useMemo<Entry[]>(() => {
    const known = new Map<string, Entry>();
    addons.forEach((addon) =>
      (addon.manifest?.catalogs || []).filter(catalogShowsOnHome).forEach((catalog) => {
        const key = `${addon.manifest!.id}_${catalog.type}_${catalog.id}`;
        if (known.has(key)) return;
        known.set(key, {
          addon_id: addon.manifest!.id,
          type: catalog.type,
          catalog_id: catalog.id,
          enabled: true,
          order: 0,
          custom_title: "",
          is_collection: false,
          collection_id: "",
          label: `${catalog.name || catalog.id} · ${typeLabel(catalog.type)}`,
          source: addon.entry.name || addon.manifest!.name
        });
      })
    );
    collections.forEach((c) =>
      known.set(`collection_${c.id}`, {
        addon_id: "",
        type: "",
        catalog_id: "",
        enabled: true,
        order: 0,
        custom_title: "",
        is_collection: true,
        collection_id: c.id,
        label: c.title,
        source: "Collection"
      })
    );
    const ordered: Entry[] = [];
    (home?.items || []).forEach((item) => {
      const key = item.is_collection ? `collection_${item.collection_id}` : `${item.addon_id}_${item.type}_${item.catalog_id}`;
      const entry = known.get(key);
      if (!entry) return;
      ordered.push({ ...entry, enabled: item.enabled, custom_title: item.custom_title });
      known.delete(key);
    });
    return [...ordered, ...known.values()];
  }, [addons, home, collections]);

  const [entries, setEntries] = useState<Entry[]>(initial);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (!dirty) setEntries(initial);
  }, [initial, dirty]);

  const update = (next: Entry[]) => {
    setEntries(next);
    setDirty(true);
  };
  const move = (i: number, dir: -1 | 1) => {
    const j = i + dir;
    if (j < 0 || j >= entries.length) return;
    const next = [...entries];
    [next[i], next[j]] = [next[j], next[i]];
    update(next);
  };

  const save = async () => {
    setSaving(true);
    try {
      await saveHome({
        ...(home || {}),
        items: entries.map(({ label: _l, source: _s, ...item }, index) => {
          void _l;
          void _s;
          return { ...item, order: index };
        })
      });
      setDirty(false);
      toast("Home layout saved to all your devices", "success");
    } catch (e) {
      toastError(e);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="animate-fade-in">
      <PageHeader
        title="Home layout"
        subtitle="Shared with the Home screen of your other Nuvio apps on this profile."
        right={
          <div className="flex gap-2">
            <IconButton label="Back" variant="solid" onClick={() => navigate(-1)}>
              <ArrowLeft size={18} />
            </IconButton>
            <Button variant="primary" disabled={!dirty} loading={saving} onClick={() => void save()}>
              Save
            </Button>
          </div>
        }
      />
      <div className="mx-auto max-w-3xl px-[var(--page-x)] pb-12">
        {loading && entries.length === 0 ? (
          <div className="grid place-items-center py-16 text-muted">
            <Spinner />
          </div>
        ) : (
          <ul className="divide-y divide-line overflow-hidden rounded-3xl border border-line bg-surface">
            {entries.map((entry, i) => (
              <li key={entry.is_collection ? entry.collection_id : `${entry.addon_id}_${entry.type}_${entry.catalog_id}`} className={clsx("flex items-center gap-3 px-4 py-3", !entry.enabled && "opacity-50")}>
                {entry.is_collection && <FolderOpen size={16} className="shrink-0 text-accent-strong" />}
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">{entry.custom_title || entry.label}</div>
                  <div className="truncate text-xs text-faint">{entry.source}</div>
                </div>
                <div className="flex items-center gap-1">
                  <IconButton label="Move up" size="sm" disabled={i === 0} onClick={() => move(i, -1)}>
                    <ArrowUp size={16} />
                  </IconButton>
                  <IconButton label="Move down" size="sm" disabled={i === entries.length - 1} onClick={() => move(i, 1)}>
                    <ArrowDown size={16} />
                  </IconButton>
                  <Toggle
                    checked={entry.enabled}
                    label={`Show ${entry.label}`}
                    onChange={(enabled) => update(entries.map((e, n) => (n === i ? { ...e, enabled } : e)))}
                  />
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
