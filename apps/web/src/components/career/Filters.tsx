// Filters for the player, team and head-to-head pages (S9b): dates, context, tournament and
// capture level (L2 and L3 numbers only count tagged matches, S6 D10).
import type { Filters as F } from "@padel-coach-mgmt/analytics";
import { useLiveQuery } from "dexie-react-hooks";
import { useId } from "react";
import { useTranslation } from "react-i18next";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { db } from "@/db/db";

export function Filters({ value, onChange }: { value: F; onChange: (f: F) => void }) {
  const { t } = useTranslation();
  const id = useId();
  const tournaments = useLiveQuery(() => db.tournaments.filter((x) => !x.deletedAt).toArray());
  const set = (patch: Partial<F>) => {
    const next: Record<string, unknown> = { ...value, ...patch };
    for (const k of Object.keys(next)) if (next[k] === "" || next[k] === undefined) delete next[k];
    onChange(next as F);
  };
  return (
    <fieldset className="grid grid-cols-2 gap-2 rounded-2xl border bg-card p-3 sm:grid-cols-5">
      <legend className="sr-only">{t("career.filters")}</legend>
      <Label className="grid gap-1 text-xs" htmlFor={`${id}-from`}>
        {t("career.from")}
        <Input
          id={`${id}-from`}
          type="date"
          value={value.from ?? ""}
          onChange={(e) => set({ from: e.target.value })}
        />
      </Label>
      <Label className="grid gap-1 text-xs" htmlFor={`${id}-to`}>
        {t("career.to")}
        <Input
          id={`${id}-to`}
          type="date"
          value={value.to ?? ""}
          onChange={(e) => set({ to: e.target.value })}
        />
      </Label>
      <Label className="grid gap-1 text-xs" htmlFor={`${id}-context`}>
        {t("career.context")}
        <NativeSelect
          id={`${id}-context`}
          value={value.contexts?.[0] ?? ""}
          onChange={(e) => set({ contexts: e.target.value ? [e.target.value] : undefined })}
        >
          <option value="">{t("career.all")}</option>
          {(["friendly", "league", "tournament"] as const).map((c) => (
            <option key={c} value={c}>
              {t(`context.${c}`)}
            </option>
          ))}
        </NativeSelect>
      </Label>
      <Label className="grid gap-1 text-xs" htmlFor={`${id}-tournament`}>
        {t("career.tournament")}
        <NativeSelect
          id={`${id}-tournament`}
          value={value.tournamentId ?? ""}
          onChange={(e) => set({ tournamentId: e.target.value })}
        >
          <option value="">{t("career.all")}</option>
          {tournaments?.map((x) => (
            <option key={x.id} value={x.id}>
              {x.name}
            </option>
          ))}
        </NativeSelect>
      </Label>
      <Label className="grid gap-1 text-xs" htmlFor={`${id}-level`}>
        {t("career.level")}
        <NativeSelect
          id={`${id}-level`}
          value={value.minLevel ?? ""}
          onChange={(e) => set({ minLevel: (e.target.value || undefined) as F["minLevel"] })}
        >
          <option value="">{t("career.anyLevel")}</option>
          <option value="L2">{t("career.l2Up")}</option>
          <option value="L3">{t("career.l3")}</option>
        </NativeSelect>
      </Label>
    </fieldset>
  );
}
