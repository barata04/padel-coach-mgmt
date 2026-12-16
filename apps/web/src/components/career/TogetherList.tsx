// Partners, opponents or opposing pairs, with matches and win rate together (S9b).
import type { Together } from "@padel-coach-mgmt/analytics";
import { Link } from "@tanstack/react-router";
import { useId } from "react";
import { useTranslation } from "react-i18next";
import { ListCard } from "@/components/courtside/bits";
import { pct } from "./Record";

export function TogetherList({
  title,
  rows,
  name,
  link,
  testId,
}: {
  title: string;
  rows: readonly Together[];
  name: (ids: readonly string[]) => string;
  /** Where a row leads: a player's or a pair's page, or a head to head. */
  link: (ids: readonly string[]) => { to: string; search?: Record<string, string> };
  testId: string;
}) {
  const { t } = useTranslation();
  const id = useId();
  return (
    <section aria-labelledby={id} className="flex flex-col gap-2" data-testid={testId}>
      <h2 id={id} className="mx-1 font-bold text-lg">
        {title}
      </h2>
      {rows.length === 0 ? (
        <p className="rounded-2xl border bg-card p-4 text-muted-foreground">{t("career.none")}</p>
      ) : (
        <ListCard>
          {rows.slice(0, 10).map((r) => {
            const to = link(r.ids);
            return (
              <Link
                key={r.ids.join("+")}
                to={to.to}
                search={to.search}
                className="flex min-h-12 items-center gap-3 px-3.5 py-2 text-sm outline-none hover:bg-raised/50 focus-visible:ring-[3px] focus-visible:ring-ring focus-visible:ring-inset"
              >
                <span className="min-w-0 flex-1 truncate font-semibold">{name(r.ids)}</span>
                <span className="text-muted-foreground tabular-nums">
                  {t("career.matchesN", { count: r.matches })}
                </span>
                <span className="w-12 text-right font-bold tabular-nums">{pct(r.winRate)}</span>
              </Link>
            );
          })}
        </ListCard>
      )}
    </section>
  );
}
