import { create } from "zustand";
import { env } from "@/env";
import type { DebridService } from "@/lib/debrid/providers";
import { readJson, writeJson } from "@/lib/storage";

/**
 * The user's debrid account. Kept in this browser only: API keys are secrets
 * and are never written to the sync backend.
 */
type DebridValues = {
  service: DebridService | null;
  apiKey: string;
  /** Use the service's transcoded copies for files this browser can't decode. */
  transcode: boolean;
};

type DebridState = DebridValues & {
  connect: (service: DebridService, apiKey: string) => void;
  disconnect: () => void;
  setTranscode: (value: boolean) => void;
};

const KEY = "debrid";
const initial = readJson<DebridValues>(KEY, { service: null, apiKey: "", transcode: true });

export const useDebrid = create<DebridState>((set, get) => {
  const save = (patch: Partial<DebridValues>) => {
    set(patch);
    const { service, apiKey, transcode } = get();
    writeJson(KEY, { service, apiKey, transcode });
  };
  return {
    ...initial,
    connect: (service, apiKey) => save({ service, apiKey: apiKey.trim() }),
    disconnect: () => save({ service: null, apiKey: "" }),
    setTranscode: (transcode) => save({ transcode })
  };
});

export type DebridConfig = { service: DebridService; apiKey: string; transcode: boolean };

/** The active account, or null when none is connected (or the host turned debrid off). */
export function activeDebrid(state: DebridValues = useDebrid.getState()): DebridConfig | null {
  if (!env.debridEnabled || !state.service || !state.apiKey) return null;
  return { service: state.service, apiKey: state.apiKey, transcode: state.transcode };
}

export const useActiveDebrid = () =>
  activeDebrid({
    service: useDebrid((s) => s.service),
    apiKey: useDebrid((s) => s.apiKey),
    transcode: useDebrid((s) => s.transcode)
  });
