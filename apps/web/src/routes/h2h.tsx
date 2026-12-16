// Head to head (S9b): any two players or pairs on opposite sides of the net: their matches,
// sets, points won and pressure points.
import { type Filters as F, filterFacts, headToHead, pairsOf } from "@padel-coach-mgmt/analytics";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useId, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { z } from "zod";
import { AppHeader } from "@/components/AppHeader";
import { Filters } from "@/components/career/Filters";
import { ListCard } from "@/components/courtside/bits";
import { Table } from "@/components/stats/MatchStats";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { useCareer } from "@/hooks/useCareer";
import { shortDate } from "@/lib/dates";

export const Route = createFileRoute("/h2h")({
  validateSearch: z.object({ x: z.string().optional(), y: z.string().optional() }),
  component: HeadToHeadPage,
});

function HeadToHeadPage() {
  const { t, i18n } = useTranslation();
  const id = useId();
  const navigate = useNavigate({ from: "/h2h" });
  const { x = "", y = "" } = Route.useSearch();
  const career = useCareer();
  const [filters, setFilters] = useState<F>({});
  const facts = useMemo(
    () => (career ? filterFacts(career.facts, filters) : []),
    [career, filters],
  );
  const xs = useMemo(() => (x ? x.split(",") : []), [x]);
  const ys = useMemo(() => (y ? y.split(",") : []), [y]);
  const result = useMemo(() => headToHead(facts, xs, ys), [facts, xs, ys]);
  if (!career) return null;
  const name = (ids: readonly string[]) => ids.map(career.name).join(" / ");
  const players = [...career.players.values()].filter((p) => !p.deletedAt && !p.mergedInto);
  const pairs = pairsOf(career.facts);
  const picker = (which: "x" | "y", value: string) => (
    <Label className="grid gap-1 text-sm" htmlFor={`${id}-${which}`}>
      {t(which === "x" ? "career.sideX" : "career.sideY")}
      <NativeSelect
        id={`${id}-${which}`}
        value={value}
        onChange={(e) =>
          void navigate({
            search: { x: x || undefined, y: y || undefined, [which]: e.target.value || undefined },
          })
        }
      >
        <option value="">{t("tournaments.choose")}</option>
        <optgroup label={t("career.pairs")}>
          {pairs.map((p) => (
            <option key={p.key} value={p.players.join(",")}>
              {name(p.players)}
            </option>
          ))}
        </optgroup>
        <optgroup label={t("players.title")}>
          {players.map((p) => (
            <option key={p.id} value={p.id}>
              {p.displayName}
            </option>
          ))}
        </optgroup>
      </NativeSelect>
    </Label>
  );
  const ready = xs.length > 0 && ys.length > 0;
  return (
    <div className="flex min-h-dvh flex-col">
      <AppHeader title={t("career.headToHead")} back="/players" />
      <main className="mx-auto flex w-full max-w-5xl flex-col gap-4 px-4 pb-10">
        <div className="grid gap-2 rounded-2xl border bg-card p-3 sm:grid-cols-2">
          {picker("x", x)}
          {picker("y", y)}
        </div>
        <Filters value={filters} onChange={setFilters} />
        {ready && (
          <div data-testid="h2h" className="flex flex-col gap-4">
            <Table
              caption={t("career.h2hCaption", { x: name(xs), y: name(ys) })}
              head={["", name(xs), name(ys)]}
              rows={[
                [t("career.wins"), String(result.wins.x), String(result.wins.y)],
                [t("career.sets"), String(result.sets.x), String(result.sets.y)],
                [t("career.pointsWonN"), String(result.points.x), String(result.points.y)],
                [t("career.pressureWon"), String(result.pressure.x), String(result.pressure.y)],
              ]}
            />
            {result.matches.length === 0 ? (
              <p className="rounded-2xl border bg-card p-4 text-muted-foreground">
                {t("career.noMeetings")}
              </p>
            ) : (
              <ListCard>
                {[...result.matches].reverse().map((m) => (
                  <Link
                    key={m.id}
                    to="/matches/$matchId/details"
                    params={{ matchId: m.id }}
                    className="flex min-h-12 items-center gap-3 px-3.5 py-2 text-sm outline-none hover:bg-raised/50 focus-visible:ring-[3px] focus-visible:ring-ring focus-visible:ring-inset"
                  >
                    <span className="flex-1">{shortDate(new Date(m.date), i18n.language)}</span>
                    <span className="font-bold tabular-nums">
                      {m.sets.x}–{m.sets.y}
                    </span>
                    <span className="w-28 truncate text-right">
                      {m.winner === "x" ? name(xs) : m.winner === "y" ? name(ys) : "–"}
                    </span>
                  </Link>
                ))}
              </ListCard>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
