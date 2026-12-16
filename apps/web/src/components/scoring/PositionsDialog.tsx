// Who plays drive (right) and revés (left) in each pair (S9 D2), at a set's start: the receiver
// of every point is derived from it, for the return stats.
import type { PlayerRef, Positions, Team } from "@padel-coach-mgmt/scoring-engine";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { pairOf } from "@/domain/match";
import { cn } from "@/lib/utils";

export function PositionsDialog({
  open,
  onOpenChange,
  names,
  positions,
  onSave,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  names: Record<PlayerRef, string>;
  positions: Positions;
  onSave: (team: Team, drive: PlayerRef, reves: PlayerRef) => void;
}) {
  const { t } = useTranslation();
  const [drive, setDrive] = useState<Partial<Record<Team, PlayerRef>>>({});
  const chosen = (team: Team) => drive[team] ?? positions[team]?.drive;
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) setDrive({});
        onOpenChange(o);
      }}
    >
      <DialogContent closeLabel={t("common.close")}>
        <DialogTitle>{t("positions.title")}</DialogTitle>
        <DialogDescription>{t("positions.hint")}</DialogDescription>
        {(["A", "B"] as const).map((team) => (
          <fieldset key={team} className="grid gap-2">
            <legend className="mb-1 font-semibold text-sm">
              {t("positions.whoDrive", {
                pair: pairOf(team)
                  .map((p) => names[p])
                  .join(" / "),
              })}
            </legend>
            <div className="grid grid-cols-2 gap-2">
              {pairOf(team).map((p) => (
                <Button
                  key={p}
                  type="button"
                  variant="outline"
                  size="lg"
                  aria-pressed={chosen(team) === p}
                  className={cn(chosen(team) === p && "border-primary bg-primary/10")}
                  onClick={() => setDrive((d) => ({ ...d, [team]: p }))}
                >
                  {names[p]}
                </Button>
              ))}
            </div>
          </fieldset>
        ))}
        <Button
          variant="lime"
          size="lg"
          disabled={!(["A", "B"] as const).some((team) => drive[team])}
          onClick={() => {
            for (const team of ["A", "B"] as const) {
              const d = drive[team];
              if (!d || d === positions[team]?.drive) continue;
              const [p1, p2] = pairOf(team);
              onSave(team, d, d === p1 ? p2 : p1);
            }
            setDrive({});
            onOpenChange(false);
          }}
        >
          {t("positions.save")}
        </Button>
      </DialogContent>
    </Dialog>
  );
}
