// L3 capture (S9 D5): after how the point ended and by whom, the last shot (by family, then the
// shot: a family with one shot needs one tap) and the zone it was hit from, on a mini court of
// the hitter's half (S9 §3). Skippable at every step; digit keys pick on a laptop.
import {
  SHOT_FAMILIES,
  SHOTS,
  type ShotFamily,
  tagLabel,
  ZONES,
} from "@padel-coach-mgmt/contracts";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export interface L3Step {
  readonly family?: ShotFamily;
  readonly shot?: string;
}

/** The shots of a family; a family with one shot is that shot. */
export const shotsOf = (family: ShotFamily) => SHOTS.filter((s) => s.family === family);

/** What a digit (1-based) picks at a step: a family, a shot, or a zone. */
export function pickByDigit(
  step: L3Step,
  digit: number,
): { family: ShotFamily } | { shot: string } | { zone: string } | null {
  const i = digit - 1;
  if (!step.family) {
    const f = SHOT_FAMILIES[i];
    if (!f) return null;
    const only = shotsOf(f.code);
    return only.length === 1 && only[0] ? { shot: only[0].code } : { family: f.code };
  }
  if (!step.shot) {
    const s = shotsOf(step.family)[i];
    return s ? { shot: s.code } : null;
  }
  const z = ZONES[i];
  return z ? { zone: z.code } : null;
}

function Key({ n }: { n: number }) {
  return <kbd className="ml-1 hidden rounded border px-1 font-mono text-xs lg:inline">{n}</kbd>;
}

export function L3Picker({
  step,
  onFamily,
  onShot,
  onZone,
}: {
  step: L3Step;
  onFamily: (f: ShotFamily) => void;
  onShot: (code: string) => void;
  onZone: (code: string) => void;
}) {
  const { i18n, t } = useTranslation();
  const lang = i18n.language;
  if (!step.shot) {
    const options = step.family
      ? shotsOf(step.family).map((s) => ({ code: s.code, label: tagLabel(s.code, lang) }))
      : SHOT_FAMILIES.map((f) => ({
          code: f.code,
          label: lang.startsWith("pt") ? f.label.pt : f.label.en,
        }));
    return (
      <fieldset className="grid gap-2" data-testid="l3-shots">
        <legend className="sr-only">{t(step.family ? "l3.shot" : "l3.family")}</legend>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {options.map((o, i) => (
            <Button
              key={o.code}
              type="button"
              size="touch"
              variant="outline"
              className="min-w-0 px-2 text-base"
              onClick={() => {
                if (step.family) onShot(o.code);
                else {
                  const pick = pickByDigit(step, i + 1);
                  if (pick && "shot" in pick) onShot(pick.shot);
                  else onFamily(o.code as ShotFamily);
                }
              }}
            >
              <span className="truncate">{o.label}</span>
              <Key n={i + 1} />
            </Button>
          ))}
        </div>
      </fieldset>
    );
  }
  // The hitter's half: the net at the top, the back wall at the bottom; drive on the right.
  const rows = [
    ["N-R", "N-D"],
    ["T-R", "T-D"],
    ["B-R", "B-D"],
  ] as const;
  return (
    <fieldset className="grid gap-2" data-testid="l3-zones">
      <legend className="font-semibold text-muted-foreground text-sm">{t("l3.zone")}</legend>
      <div className="mx-auto grid w-full max-w-xs grid-cols-2 gap-1 rounded-xl border-4 border-primary/40 border-t-[6px] border-t-foreground/60 bg-primary/10 p-1">
        {rows.flat().map((code) => {
          const n = ZONES.findIndex((z) => z.code === code) + 1;
          return (
            <Button
              key={code}
              type="button"
              variant="outline"
              className={cn("h-16 min-w-0 flex-col gap-0 px-1 text-sm whitespace-normal")}
              aria-label={tagLabel(code, lang)}
              onClick={() => onZone(code)}
            >
              <span className="font-bold">{code}</span>
              <Key n={n} />
            </Button>
          );
        })}
      </div>
      <p className="text-center text-muted-foreground text-xs">{t("l3.zoneHint")}</p>
    </fieldset>
  );
}
