// Fixtures by stage and round (S8a), for the owner (tap to act) and the public page (read only).
// Statuses are always words with an icon, never colour alone (S3c §3.1).
import type { Fixture } from "@padel-coach-mgmt/tournaments";
import { CheckIcon, ClockIcon, FileTextIcon, RadioIcon } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Chip, ListCard, Section } from "@/components/courtside/bits";
import { knockoutRoundKey, type TournamentView } from "@/domain/tournament";
import { timeOf } from "@/lib/dates";
import { cn } from "@/lib/utils";

export function useRoundTitle(view: TournamentView) {
  const { t } = useTranslation();
  const rounds = Math.max(
    0,
    ...view.draw.fixtures.filter((f) => f.stage === "knockout").map((f) => f.round),
  );
  return (f: Pick<Fixture, "stage" | "round" | "groupId">) => {
    if (f.stage === "group") {
      const g = view.draw.groups.find((x) => x.id === f.groupId);
      return view.draw.groups.length > 1
        ? t("tournaments.groupRound", { group: g?.name ?? "", round: f.round })
        : t("tournaments.rounds.round", { n: f.round });
    }
    if (f.stage === "round") return t("tournaments.rounds.round", { n: f.round });
    const k = knockoutRoundKey(f.round, rounds);
    return t(k.key, { n: k.n });
  };
}

export function FixtureStatus({ view, fixture }: { view: TournamentView; fixture: Fixture }) {
  const { t } = useTranslation();
  const status = view.tour.status(fixture);
  const score = view.score(fixture);
  if (status === "live") {
    return (
      <Chip tone="lime" icon={RadioIcon}>
        {t("tournaments.status.live")}
      </Chip>
    );
  }
  if (status === "done") {
    if (score?.walkover) return <Chip icon={CheckIcon}>{t("tournaments.status.walkover")}</Chip>;
    if (score?.resultOnly)
      return <Chip icon={FileTextIcon}>{t("tournaments.status.resultOnly")}</Chip>;
    return (
      <Chip tone="success" icon={CheckIcon}>
        {t("tournaments.status.done")}
      </Chip>
    );
  }
  return (
    <Chip icon={ClockIcon}>
      {t(status === "ready" ? "tournaments.status.ready" : "tournaments.status.waiting")}
    </Chip>
  );
}

function SideName({
  view,
  fixture,
  side,
}: {
  view: TournamentView;
  fixture: Fixture;
  side: "A" | "B";
}) {
  const { t } = useTranslation();
  const name = view.sideName(fixture, side);
  const winner = view.tour.outcome(fixture)?.winner === side;
  return (
    <span
      className={cn("min-w-0 truncate", winner && "font-bold", !name && "text-muted-foreground")}
    >
      {name ?? t("tournaments.tbd")}
    </span>
  );
}

export function FixtureRow({
  view,
  fixture,
  onOpen,
  aside,
}: {
  view: TournamentView;
  fixture: Fixture;
  onOpen?: () => void;
  aside?: ReactNode;
}) {
  const { t, i18n } = useTranslation();
  const score = view.score(fixture);
  const body = (
    <>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5 text-left">
        <SideName view={view} fixture={fixture} side="A" />
        <SideName view={view} fixture={fixture} side="B" />
      </span>
      <span className="flex shrink-0 flex-col items-end gap-1">
        <FixtureStatus view={view} fixture={fixture} />
        {score?.text && (
          <span className="font-semibold text-sm tabular-nums" data-testid="fixture-score">
            {score.text}
            {score.points && <span className="text-muted-foreground"> · {score.points}</span>}
          </span>
        )}
        {(fixture.court || fixture.time) && (
          <span className="text-muted-foreground text-xs">
            {[
              fixture.court ? t("tournaments.court", { court: fixture.court }) : null,
              fixture.time && !score ? timeOf(fixture.time, i18n.language) : null,
            ]
              .filter(Boolean)
              .join(" · ")}
          </span>
        )}
      </span>
      {aside}
    </>
  );
  const cls = "flex min-h-16 w-full items-center gap-3 px-4 py-2.5";
  return onOpen ? (
    <button
      type="button"
      data-testid="fixture"
      onClick={onOpen}
      className={cn(
        cls,
        "outline-none hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring",
      )}
    >
      {body}
    </button>
  ) : (
    <div data-testid="fixture" className={cls}>
      {body}
    </div>
  );
}

/** Fixtures in play order: groups round by round, then the knockout. */
export function FixtureList({
  view,
  onOpen,
}: {
  view: TournamentView;
  onOpen?: (f: Fixture) => void;
}) {
  const title = useRoundTitle(view);
  const sections = new Map<string, Fixture[]>();
  const sorted = [...view.draw.fixtures].sort(
    (a, b) =>
      (a.stage === b.stage ? 0 : a.stage === "group" ? -1 : 1) ||
      a.round - b.round ||
      (a.groupId ?? "").localeCompare(b.groupId ?? "") ||
      (a.slot ?? 0) - (b.slot ?? 0),
  );
  for (const f of sorted) {
    const key = title(f);
    sections.set(key, [...(sections.get(key) ?? []), f]);
  }
  return (
    <div className="flex flex-col gap-5">
      {[...sections].map(([name, fixtures]) => (
        <Section key={name} title={name}>
          <ListCard>
            {fixtures.map((f) => (
              <FixtureRow
                key={f.id}
                view={view}
                fixture={f}
                {...(onOpen ? { onOpen: () => onOpen(f) } : {})}
              />
            ))}
          </ListCard>
        </Section>
      ))}
    </div>
  );
}
