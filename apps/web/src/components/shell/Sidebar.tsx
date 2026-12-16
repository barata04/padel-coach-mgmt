// The laptop sidebar (S3c §3.2): the same entries as the tabs, the sync status, "+ New match"
// with its N shortcut, and the live match.
import { Link } from "@tanstack/react-router";
import { PlusIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
import { SyncStatus } from "@/components/sync/SyncStatus";
import { currentPoints } from "@/domain/format";
import type { MatchListItem } from "@/hooks/useMatchList";
import { cn } from "@/lib/utils";
import { NAV } from "./nav";

export function Sidebar({ live, className }: { live: MatchListItem | null; className?: string }) {
  const { t } = useTranslation();
  return (
    <aside
      className={cn(
        "dark sticky top-0 h-dvh w-64 shrink-0 flex-col gap-1 bg-night px-4 py-6 text-night-text",
        className,
      )}
    >
      <div className="flex items-center gap-2.5 px-2 pb-6">
        <span
          aria-hidden="true"
          className="grid size-9 place-items-center rounded-xl bg-lime font-bold font-display text-on-lime"
        >
          P
        </span>
        <span className="font-bold font-display text-lg">{t("app.title")}</span>
      </div>
      <Link
        to="/matches/new"
        className="mb-4 flex h-11 items-center gap-2 rounded-xl bg-lime px-3 font-bold text-on-lime outline-none focus-visible:ring-[3px] focus-visible:ring-ring"
        aria-keyshortcuts="N"
      >
        <PlusIcon className="size-5" aria-hidden="true" />
        {t("home.newMatch")}
        <kbd className="ml-auto font-semibold text-xs opacity-70">N</kbd>
      </Link>
      <nav aria-label={t("tabs.label")} className="flex flex-col gap-1">
        {NAV.map(({ to, label, icon: Icon }) => (
          <Link
            key={to}
            to={to}
            activeOptions={{ exact: to === "/" }}
            className="flex h-11 items-center gap-3 rounded-xl px-3 font-semibold outline-none hover:bg-night-raised focus-visible:ring-[3px] focus-visible:ring-ring data-[status=active]:bg-night-raised data-[status=active]:text-lime"
          >
            <Icon className="size-5" aria-hidden="true" />
            {t(label)}
          </Link>
        ))}
      </nav>
      {live && (
        <Link
          to="/matches/$matchId"
          params={{ matchId: live.match.id }}
          className="mt-6 flex flex-col gap-1.5 rounded-2xl bg-night-raised p-3.5 outline-none focus-visible:ring-[3px] focus-visible:ring-ring"
        >
          <span className="font-extrabold text-lime text-xs uppercase tracking-wider">
            ● {t("live.label")}
          </span>
          <span className="font-semibold text-sm">
            {live.pairNames.A}{" "}
            <span className="font-display text-lime tabular-nums">
              {currentPoints(live.state).A}–{currentPoints(live.state).B}
            </span>
          </span>
          <span className="text-night-muted text-sm">
            {t("common.vs")} {live.pairNames.B}
          </span>
        </Link>
      )}
      <div className="mt-auto">
        <SyncStatus />
      </div>
    </aside>
  );
}
