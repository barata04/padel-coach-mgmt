// The pre-match form (S2 D6): format, pairs and context. It creates a scheduled match.
import { zodResolver } from "@hookform/resolvers/zod";
import type { MatchRecord } from "@padel-coach-mgmt/contracts";
import { type MatchFormat, PRESETS, type PresetId } from "@padel-coach-mgmt/scoring-engine";
import { useLiveQuery } from "dexie-react-hooks";
import { useEffect, useId, useState } from "react";
import { type UseFormRegisterReturn, useForm } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { db } from "@/db/db";
import { addPlayer, type MatchInput } from "@/db/repo";
import { PRESET_IDS, presetOf } from "@/domain/format";

const SLOTS = ["a1", "a2", "b1", "b2"] as const;
type Slot = (typeof SLOTS)[number];

const FormSchema = z
  .object({
    preset: z.custom<PresetId | "custom">(
      (v) => v === "custom" || PRESET_IDS.includes(v as PresetId),
    ),
    bestOf: z.enum(["1", "3", "5"]),
    gamesPerSet: z.enum(["4", "6"]),
    tieBreak: z.enum(["on", "off"]),
    deuceMode: z.enum(["advantage", "golden_point", "star_point"]),
    finalSet: z.enum(["standard", "advantage_set", "match_tiebreak_7", "match_tiebreak_10"]),
    a1: z.string().min(1, "required"),
    a2: z.string().min(1, "required"),
    b1: z.string().min(1, "required"),
    b2: z.string().min(1, "required"),
    context: z.enum(["friendly", "league", "tournament"]),
    venue: z.string().max(80),
    court: z.string().max(40),
    scheduledAt: z.string(),
  })
  .refine((v) => new Set([v.a1, v.a2, v.b1, v.b2]).size === 4, {
    message: "distinct",
    path: ["b2"],
  });
type FormValues = z.infer<typeof FormSchema>;

function formatFields(
  f: MatchFormat,
): Pick<FormValues, "bestOf" | "gamesPerSet" | "tieBreak" | "deuceMode" | "finalSet"> {
  return {
    bestOf: String(f.bestOf) as FormValues["bestOf"],
    gamesPerSet: (f.gamesPerSet === 4 ? "4" : "6") as FormValues["gamesPerSet"],
    tieBreak: f.tieBreakAt === null ? "off" : "on",
    deuceMode: f.deuceMode,
    finalSet:
      f.finalSet.kind === "match_tiebreak"
        ? (`match_tiebreak_${f.finalSet.points === 7 ? 7 : 10}` as const)
        : f.finalSet.kind,
  };
}

function toFormat(v: FormValues): MatchFormat {
  if (v.preset !== "custom") return PRESETS[v.preset];
  const games = Number(v.gamesPerSet);
  return {
    bestOf: Number(v.bestOf) as MatchFormat["bestOf"],
    gamesPerSet: games,
    tieBreakAt: v.tieBreak === "on" ? games : null,
    tieBreakPoints: 7,
    deuceMode: v.deuceMode,
    finalSet:
      v.finalSet === "match_tiebreak_7" || v.finalSet === "match_tiebreak_10"
        ? { kind: "match_tiebreak", points: v.finalSet === "match_tiebreak_7" ? 7 : 10 }
        : { kind: v.finalSet },
  };
}

function toInput(v: FormValues): MatchInput {
  return {
    format: toFormat(v),
    pairA: [v.a1, v.a2],
    pairB: [v.b1, v.b2],
    context: v.context,
    ...(v.venue.trim() ? { venue: v.venue.trim() } : {}),
    ...(v.court.trim() ? { court: v.court.trim() } : {}),
    ...(v.scheduledAt ? { scheduledAt: new Date(v.scheduledAt).toISOString() } : {}),
  };
}

function defaults(m?: MatchRecord): FormValues {
  const format = m?.format ?? PRESETS.CLUB_STANDARD;
  return {
    preset: presetOf(format),
    ...formatFields(format),
    a1: m?.pairA[0] ?? "",
    a2: m?.pairA[1] ?? "",
    b1: m?.pairB[0] ?? "",
    b2: m?.pairB[1] ?? "",
    context: m?.context ?? "friendly",
    venue: m?.venue ?? "",
    court: m?.court ?? "",
    scheduledAt: m?.scheduledAt ? toLocalInput(m.scheduledAt) : "",
  };
}

/** ISO → the value format of <input type="datetime-local"> in local time. */
function toLocalInput(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function MatchForm({
  initial,
  submitLabel,
  onSubmit,
}: {
  initial?: MatchRecord;
  submitLabel: string;
  onSubmit: (input: MatchInput) => Promise<void>;
}) {
  const { t } = useTranslation();
  const id = useId();
  const players = useLiveQuery(() => db.players.orderBy("displayName").toArray());
  const [guestName, setGuestName] = useState("");
  const form = useForm<FormValues>({
    resolver: zodResolver(FormSchema),
    defaultValues: defaults(initial),
  });
  const { register, handleSubmit, watch, setValue, getValues, formState } = form;
  const preset = watch("preset");
  const custom = preset === "custom";

  function onPresetChange(value: FormValues["preset"]) {
    setValue("preset", value);
    if (value !== "custom") {
      for (const [k, v] of Object.entries(formatFields(PRESETS[value]))) {
        setValue(k as keyof FormValues, v);
      }
    }
  }

  async function onAddGuest() {
    const name = guestName.trim();
    if (!name) return;
    const player = await addPlayer(db, name, true);
    // Clear the field only if it still holds this name: the next one may already be typed (a
    // sync can hold the players table for a moment).
    setGuestName((current) => (current.trim() === name ? "" : current));
    const empty = SLOTS.find((s) => !getValues(s));
    if (empty) setValue(empty, player.id, { shouldValidate: formState.isSubmitted });
  }

  // A player chosen before its option rendered (new guest, or players arriving from a sync) shows
  // as unselected in the native select; set the chosen ids again once the options are there.
  useEffect(() => {
    if (!players) return;
    for (const s of SLOTS) {
      const value = getValues(s);
      if (value) setValue(s, value);
    }
  }, [players, getValues, setValue]);

  const slotError = (s: Slot) => formState.errors[s]?.message;
  const field = (name: string) => `${id}-${name}`;

  return (
    <form
      className="flex flex-col gap-4"
      noValidate
      onSubmit={handleSubmit((v) => onSubmit(toInput(v)))}
    >
      <Card>
        <CardTitle>{t("form.format")}</CardTitle>
        <Field id={field("preset")} label={t("form.preset")}>
          <NativeSelect
            id={field("preset")}
            value={preset}
            onChange={(e) => onPresetChange(e.target.value as FormValues["preset"])}
          >
            {PRESET_IDS.map((p) => (
              <option key={p} value={p}>
                {t(`presets.${p}`)}
              </option>
            ))}
            <option value="custom">{t("presets.custom")}</option>
          </NativeSelect>
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <SelectField
            id={field("bestOf")}
            label={t("form.bestOf")}
            disabled={!custom}
            reg={register("bestOf")}
          >
            {(["1", "3", "5"] as const).map((n) => (
              <option key={n} value={n}>
                {t("form.bestOfValue", { count: Number(n) })}
              </option>
            ))}
          </SelectField>
          <SelectField
            id={field("games")}
            label={t("form.gamesPerSet")}
            disabled={!custom}
            reg={register("gamesPerSet")}
          >
            <option value="6">6</option>
            <option value="4">4</option>
          </SelectField>
          <SelectField
            id={field("tb")}
            label={t("form.tieBreak")}
            disabled={!custom}
            reg={register("tieBreak")}
          >
            <option value="on">{t("form.tieBreakOn")}</option>
            <option value="off">{t("form.tieBreakOff")}</option>
          </SelectField>
          <SelectField
            id={field("deuce")}
            label={t("form.deuceMode")}
            disabled={!custom}
            reg={register("deuceMode")}
          >
            <option value="advantage">{t("deuce.advantage")}</option>
            <option value="golden_point">{t("deuce.golden_point")}</option>
            <option value="star_point">{t("deuce.star_point")}</option>
          </SelectField>
          <SelectField
            id={field("final")}
            label={t("form.finalSet")}
            disabled={!custom}
            reg={register("finalSet")}
          >
            <option value="standard">{t("finalSet.standard")}</option>
            <option value="advantage_set">{t("finalSet.advantage_set")}</option>
            <option value="match_tiebreak_10">
              {t("finalSet.match_tiebreak", { points: 10 })}
            </option>
            <option value="match_tiebreak_7">{t("finalSet.match_tiebreak", { points: 7 })}</option>
          </SelectField>
        </div>
      </Card>

      <Card>
        <CardTitle>{t("form.players")}</CardTitle>
        <div className="grid gap-4 sm:grid-cols-2">
          {SLOTS.map((s) => (
            <SelectField
              key={s}
              id={field(s)}
              label={t(`form.slot.${s}`)}
              reg={register(s)}
              error={
                slotError(s)
                  ? t(`form.error.${slotError(s) === "distinct" ? "distinct" : "required"}`)
                  : undefined
              }
            >
              <option value="">{t("form.choosePlayer")}</option>
              {players?.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.displayName}
                </option>
              ))}
            </SelectField>
          ))}
        </div>
        <div className="flex items-end gap-2">
          <Field id={field("guest")} label={t("form.guestName")} className="flex-1">
            <Input
              id={field("guest")}
              value={guestName}
              maxLength={60}
              onChange={(e) => setGuestName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  void onAddGuest();
                }
              }}
            />
          </Field>
          <Button type="button" size="touch" variant="outline" onClick={() => void onAddGuest()}>
            {t("form.addGuest")}
          </Button>
        </div>
      </Card>

      <Card>
        <CardTitle>{t("form.details")}</CardTitle>
        <div className="grid gap-4 sm:grid-cols-2">
          <SelectField id={field("context")} label={t("form.context")} reg={register("context")}>
            <option value="friendly">{t("context.friendly")}</option>
            <option value="league">{t("context.league")}</option>
            <option value="tournament">{t("context.tournament")}</option>
          </SelectField>
          <Field id={field("when")} label={t("form.scheduledAt")}>
            <Input id={field("when")} type="datetime-local" {...register("scheduledAt")} />
          </Field>
          <Field id={field("venue")} label={t("form.venue")}>
            <Input id={field("venue")} maxLength={80} {...register("venue")} />
          </Field>
          <Field id={field("court")} label={t("form.court")}>
            <Input id={field("court")} maxLength={40} {...register("court")} />
          </Field>
        </div>
      </Card>

      <Button type="submit" size="touch" disabled={formState.isSubmitting}>
        {submitLabel}
      </Button>
    </form>
  );
}

function Field({
  id,
  label,
  error,
  className,
  children,
}: {
  id: string;
  label: string;
  error?: string | undefined;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={`grid gap-2 ${className ?? ""}`}>
      <Label htmlFor={id}>{label}</Label>
      {children}
      {error && (
        <p id={`${id}-error`} className="text-destructive text-sm">
          {error}
        </p>
      )}
    </div>
  );
}

function SelectField({
  id,
  label,
  reg,
  disabled,
  error,
  children,
}: {
  id: string;
  label: string;
  reg: UseFormRegisterReturn;
  disabled?: boolean;
  error?: string | undefined;
  children: React.ReactNode;
}) {
  return (
    <Field id={id} label={label} error={error}>
      <NativeSelect
        id={id}
        disabled={disabled}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        {...reg}
      >
        {children}
      </NativeSelect>
    </Field>
  );
}
