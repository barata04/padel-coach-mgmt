// The outbox indicator (ADR-004): "N not synced", offline, signed out, or all synced.
import { Link } from "@tanstack/react-router";
import { useLiveQuery } from "dexie-react-hooks";
import { CheckIcon, CloudOffIcon, LogInIcon, TriangleAlertIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { db } from "@/db/db";
import { authClient } from "@/lib/auth-client";
import { cn } from "@/lib/utils";
import { useSyncStore } from "@/stores/sync";
import { outboxCounts } from "@/sync/worker";

export function SyncStatus({ compact = false }: { compact?: boolean }) {
  const { t } = useTranslation();
  const counts = useLiveQuery(() => outboxCounts(db));
  const phase = useSyncStore((s) => s.phase);
  const authRequired = useSyncStore((s) => s.authRequired);
  const session = authClient.useSession();
  if (!counts) return null;
  const { pending, rejected } = counts;
  // Signed out: the server said so (401), or the session check answered with no session. A
  // failed check (e.g. offline) proves nothing, so it doesn't count.
  const signedOut = authRequired || (!session.isPending && !session.error && !session.data);

  if (signedOut) {
    return (
      <Button asChild variant="outline" className="h-9 rounded-full px-3">
        <Link
          to="/sign-in"
          data-testid="sync-status"
          data-state="signed-out"
          aria-label={pending > 0 ? t("sync.signInPending", { count: pending }) : t("sync.signIn")}
        >
          <LogInIcon aria-hidden="true" />
          {/* Short on screen; the accessible name starts with the same words. */}
          <span>{t("sync.signInShort")}</span>
        </Link>
      </Button>
    );
  }

  const state = rejected > 0 ? "rejected" : pending > 0 ? "pending" : "synced";
  const offline = phase === "offline";
  const text =
    state === "rejected"
      ? t("sync.rejected", { count: rejected })
      : state === "pending"
        ? t(offline ? "sync.offlinePending" : "sync.pending", { count: pending })
        : t("sync.synced");
  /** Short words for the compact form (S3c §3.4): "Offline · 4", never an icon alone. */
  const short =
    state === "rejected"
      ? t("sync.short.rejected", { count: rejected })
      : state === "pending"
        ? t(offline ? "sync.short.offline" : "sync.short.pending", { count: pending })
        : t("sync.short.synced");
  const Icon =
    state === "rejected"
      ? TriangleAlertIcon
      : offline || state === "pending"
        ? CloudOffIcon
        : CheckIcon;
  return (
    <output
      data-testid="sync-status"
      data-state={state}
      data-pending={pending}
      aria-live="polite"
      className={cn(
        "flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 font-semibold text-[13px]",
        state === "rejected"
          ? "bg-destructive text-white"
          : state === "pending"
            ? "bg-warn-soft text-warn-text"
            : "bg-success-soft text-success-text",
      )}
    >
      <Icon className="size-4 shrink-0" aria-hidden="true" />
      {compact ? (
        <>
          <span aria-hidden="true">{short}</span>
          <span className="sr-only">{text}</span>
        </>
      ) : (
        <span>{text}</span>
      )}
    </output>
  );
}
