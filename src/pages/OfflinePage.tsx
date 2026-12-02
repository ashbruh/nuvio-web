import { CloudOff } from "lucide-react";
import { useState } from "react";
import { env } from "@/env";
import { useSession } from "@/stores/session";
import { Button, EmptyState } from "@/components/ui";
import { ServerPicker } from "@/components/ServerPicker";

export function OfflinePage() {
  const error = useSession((s) => s.bootError);
  const boot = useSession((s) => s.boot);
  const [open, setOpen] = useState(false);
  return (
    <div className="grid min-h-dvh place-items-center">
      <EmptyState
        icon={<CloudOff size={28} />}
        title="Can't reach the Nuvio server"
        body={
          <>
            {error || "The server didn't respond."}
            <br />
            Check your connection, then try again.
          </>
        }
        action={
          <div className="flex flex-wrap justify-center gap-2">
            <Button variant="primary" onClick={() => void boot()}>
              Try again
            </Button>
            {env.allowCustomBackend && (
              <Button variant="ghost" onClick={() => setOpen(true)}>
                Change server
              </Button>
            )}
          </div>
        }
      />
      <ServerPicker open={open} onClose={() => setOpen(false)} />
    </div>
  );
}
