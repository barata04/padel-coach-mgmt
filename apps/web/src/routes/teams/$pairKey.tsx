// Team detail (S9b): the pair's record and trends, and head to head against each opposing pair.
import { type Filters as F, filterFacts, pairDetail, pairIds } from "@padel-coach-mgmt/analytics";
import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { AppHeader } from "@/components/AppHeader";
import { Filters } from "@/components/career/Filters";
import { Record } from "@/components/career/Record";
import { TogetherList } from "@/components/career/TogetherList";
import { Trends } from "@/components/career/Trends";
import { useCareer } from "@/hooks/useCareer";

export const Route = createFileRoute("/teams/$pairKey")({
  component: TeamPage,
});

function TeamPage() {
  const { pairKey } = Route.useParams();
  const { t } = useTranslation();
  const career = useCareer();
  const [filters, setFilters] = useState<F>({});
  const view = useMemo(
    () => pairDetail(career ? filterFacts(career.facts, filters) : [], pairKey),
    [career, filters, pairKey],
  );
  if (!career) return null;
  const names = (ids: readonly string[]) => ids.map(career.name).join(" / ");
  return (
    <div className="flex min-h-dvh flex-col">
      <AppHeader title={names(pairIds(pairKey))} back="/players" />
      <main className="mx-auto flex w-full max-w-5xl flex-col gap-4 px-4 pb-10">
        <Filters value={filters} onChange={setFilters} />
        <Record record={view.record} />
        <Trends trends={view.trends} />
        <TogetherList
          title={t("career.headToHead")}
          rows={view.opponents}
          name={names}
          testId="team-opponents"
          link={(ids) => ({
            to: "/h2h",
            search: { x: pairIds(pairKey).join(","), y: ids.join(",") },
          })}
        />
      </main>
    </div>
  );
}
