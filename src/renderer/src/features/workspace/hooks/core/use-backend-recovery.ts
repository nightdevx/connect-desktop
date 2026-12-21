import { useEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useUiStore } from "@/store/ui-store";
import {
  createRecoveryTracker,
  isRecoveredBy,
  RECOVERED_QUERY_ROOTS,
  type RecoveryStream,
} from "./backend-recovery";
import { streamReconnect } from "./stream-reconnect";

const STREAMS = Object.keys(RECOVERED_QUERY_ROOTS) as RecoveryStream[];

export function useBackendRecovery(enabled: boolean): void {
  const queryClient = useQueryClient();
  const setStatus = useUiStore((state) => state.setStatus);
  // One watcher for the one socket the three streams share: it coming back
  // refreshes what each of them feeds and says so once. There used to be one
  // per stream plus one for the announcement, fed by three subscriptions.
  const trackerRef = useRef(createRecoveryTracker());

  useEffect(() => {
    if (!enabled) {
      return;
    }

    return streamReconnect.onStatus((status) => {
      if (!trackerRef.current.observe(status, Date.now())) {
        return;
      }
      setStatus("Sunucu bağlantısı geri geldi.", "ok");
      void queryClient.invalidateQueries({
        predicate: (query) => STREAMS.some((stream) => isRecoveredBy(stream, query.queryKey)),
      });
    });
  }, [enabled, queryClient, setStatus]);
}
