// Teams (S9b, D10): every pair that has played, with matches, win rate and form.
import { type Filters as F, filterFacts, pairsOf } from "@padel-coach-mgmt/analytics";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { AppHeader } from "@/components/AppHeader";
import { Filters } from "@/components/career/Filters";
import { pct } from "@/components/career/Record";
import { ListCard } from "@/components/courtside/bits";
import { useCareer } from "@/hooks/useCareer";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/teams/")({
  component: Teams,
});

function Teams() {
  const { t } = useTranslation();
  const career = useCareer();
  const [filters, setFilters] = useState<F>({});
  const pairs = useMemo(
    () => (career ? pairsOf(filterFacts(career.facts, filters)) : []),
    [career, filters],
  );
  return (
    <div className="flex min-h-dvh flex-col">
      <AppHeader title={t("career.teams")} back="/players" />
      <main className="mx-auto flex w-full max-w-5xl flex-col gap-4 px-4 pb-10">
        <Filters value={filters} onChange={setFilters} />
        {career && pairs.length === 0 && (
          <p className="rounded-2xl border bg-card p-4 text-muted-foreground">
            {t("career.noTeams")}
          </p>
        )}
        {pairs.length > 0 && (
          <ListCard>
            {pairs.map((p) => (
              <Link
                key={p.key}
                to="/teams/$pairKey"
                params={{ pairKey: p.key }}
                data-testid="team-row"
                className="flex min-h-14 items-center gap-3 px-3.5 py-2 outline-none hover:bg-raised/50 focus-visible:ring-[3px] focus-visible:ring-ring focus-visible:ring-inset"
              >
                <span className="min-w-0 flex-1 truncate font-bold">
                  {p.players.map((x) => career?.name(x)).join(" / ")}
                </span>
                <span className="text-muted-foreground text-sm tabular-nums">
                  {t("career.matchesN", { count: p.matches })}
                </span>
                <span className="flex gap-0.5" aria-hidden="true">
                  {p.form.map((r, i) => (
                    <span
                      // biome-ignore lint/suspicious/noArrayIndexKey: results are positional
                      key={i}
                      className={cn(
                        "size-1.5 rounded-[2px]",
                        r === "W" ? "bg-success" : "bg-input",
                      )}
                    />
                  ))}
                </span>
                <span className="w-12 text-right font-bold tabular-nums">{pct(p.winRate)}</span>
              </Link>
            ))}
          </ListCard>
        )}
      </main>
    </div>
  );
}
