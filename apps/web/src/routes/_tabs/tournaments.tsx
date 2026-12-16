// Tournaments (S8a, D8: the fifth tab): every tournament on this device, newest first.
import { createFileRoute, Link } from "@tanstack/react-router";
import { PlusIcon, TrophyIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Chip, ListCard, PageTitle } from "@/components/courtside/bits";
import { buttonVariants } from "@/components/ui/button";
import { useTournamentList } from "@/hooks/useTournament";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_tabs/tournaments")({
  component: Tournaments,
});

function Tournaments() {
  const { t } = useTranslation();
  const list = useTournamentList();
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col">
      <header className="flex items-center gap-2 border-b bg-card px-4 pt-4 pb-3 xl:border-0 xl:bg-transparent xl:px-8 xl:pt-7">
        <PageTitle className="flex-1">{t("tournaments.title")}</PageTitle>
        <Link to="/tournaments/new" className={cn(buttonVariants({ variant: "lime", size: "lg" }))}>
          <PlusIcon />
          {t("tournaments.new")}
        </Link>
      </header>
      <div className="px-4 py-3 xl:px-8">
        {list?.length === 0 && (
          <p className="rounded-2xl border bg-card p-4 text-muted-foreground">
            {t("tournaments.empty")}
          </p>
        )}
        {list && list.length > 0 && (
          <ListCard>
            {list.map((x) => (
              <Link
                key={x.id}
                to="/tournaments/$tournamentId"
                params={{ tournamentId: x.id }}
                data-testid="tournament-row"
                className="flex min-h-[68px] items-center gap-3 px-3.5 py-2.5 outline-none hover:bg-raised/50 focus-visible:ring-[3px] focus-visible:ring-ring focus-visible:ring-inset"
              >
                <TrophyIcon className="size-6 shrink-0 text-muted-foreground" aria-hidden="true" />
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="truncate font-bold text-[15px]">{x.name}</span>
                  <span className="truncate text-muted-foreground text-xs">
                    {[
                      t(`tournaments.formats.${x.format}`),
                      t("tournaments.pairs", { count: x.draw?.entries.length ?? 0 }),
                      x.venue,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </span>
                {x.uploadedVersion !== x.updatedAt && <Chip>{t("tournaments.notSynced")}</Chip>}
              </Link>
            ))}
          </ListCard>
        )}
      </div>
    </div>
  );
}
