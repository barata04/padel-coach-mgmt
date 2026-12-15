// Asks the browser not to evict the local database (S2 D7). Harmless if refused or missing.
import { useEffect } from "react";

export function usePersistentStorage(): void {
  useEffect(() => {
    void navigator.storage?.persist?.().catch(() => false);
  }, []);
}
