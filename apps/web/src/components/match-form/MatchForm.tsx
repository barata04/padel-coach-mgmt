// The pre-match form (S2 D6), laid out as in the S3c design: preset cards, pair slots, optional
// details and a sticky create button that says what is missing. It creates a scheduled match.
import { zodResolver } from "@hookform/resolvers/zod";
import type { MatchRecord } from "@padel-coach-mgmt/contracts";
import { type MatchFormat, PRESETS, type PresetId } from "@padel-coach-mgmt/scoring-engine";
import { useLiveQuery } from "dexie-react-hooks";
import { ChevronDownIcon, UserPlusIcon } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { type UseFormRegisterReturn, useForm } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { z } from "zod";
import { playerMeta } from "@/components/players/meta";
import { PlayerDialog } from "@/components/players/PlayerDialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { db } from "@/db/db";
import { addPlayer, type MatchInput } from "@/db/repo";
import { PRESET_IDS, presetOf } from "@/domain/format";
import { cn } from "@/lib/utils";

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
    captureLevel: z.enum(["L1", "L2", "L3"]),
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
    ...(v.captureLevel !== "L1" ? { captureLevel: v.captureLevel } : {}),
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
    captureLevel: m?.captureLevel ?? "L1",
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
  const players = useLiveQuery(() =>
    db.players
      .orderBy("displayName")
      .filter((p) => !p.deletedAt)
      .toArray(),
  );
  const [guestName, setGuestName] = useState("");
  const [adding, setAdding] = useState(false);
  const form = useForm<FormValues>({
    resolver: zodResolver(FormSchema),
    defaultValues: defaults(initial),
  });
  const { register, handleSubmit, watch, setValue, getValues, formState } = form;
  const preset = watch("preset");
  const custom = preset === "custom";
  const [customOpen, setCustomOpen] = useState(custom);
  const chosen = watch(SLOTS);
  const missing = chosen.filter((v) => !v).length;
  const hasDetails = !!(
    initial?.venue ||
    initial?.court ||
    initial?.scheduledAt ||
    (initial?.captureLevel ?? "L1") !== "L1"
  );

  function onPresetChange(value: FormValues["preset"]) {
    setValue("preset", value);
    if (value !== "custom") {
      setCustomOpen(false);
      for (const [k, v] of Object.entries(formatFields(PRESETS[value]))) {
        setValue(k as keyof FormValues, v);
      }
    }
  }

  /** Puts a new player in the first empty slot. */
  function fillEmptySlot(playerId: string) {
    const empty = SLOTS.find((s) => !getValues(s));
    if (empty) setValue(empty, playerId, { shouldValidate: formState.isSubmitted });
  }

  async function onAddGuest() {
    const name = guestName.trim();
    if (!name) return;
    const player = await addPlayer(db, name, true);
    // Clear the field only if it still holds this name: the next one may already be typed (a
    // sync can hold the players table for a moment).
    setGuestName((current) => (current.trim() === name ? "" : current));
    fillEmptySlot(player.id);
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
  const byId = new Map(players?.map((p) => [p.id, p]));

  return (
    <form
      className="flex flex-1 flex-col"
      noValidate
      onSubmit={handleSubmit((v) => onSubmit(toInput(v)))}
    >
      <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 px-4 pt-1 pb-6">
        <section className="flex flex-col gap-2.5" aria-labelledby={field("format-h")}>
          <h2 id={field("format-h")} className={HEADING}>
            {t("form.format")}
          </h2>
          <div
            role="radiogroup"
            aria-labelledby={field("format-h")}
            className="grid grid-cols-2 gap-2 lg:grid-cols-4"
          >
            {PRESET_IDS.map((p) => {
              const on = preset === p;
              return (
                // biome-ignore lint/a11y/useSemanticElements: preset cards, styled as a radio group
                <button
                  key={p}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => onPresetChange(p)}
                  className={cn(
                    "flex min-h-[72px] flex-col justify-center gap-0.5 rounded-2xl border-2 px-3.5 py-3 text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring",
                    on ? "border-night bg-night text-night-text" : "border-border bg-card",
                  )}
                >
                  <span className="font-bold text-[15px]">{t(`presetsShort.${p}`)}</span>
                  <span
                    className={cn(
                      "font-medium text-xs",
                      on ? "text-lime" : "text-muted-foreground",
                    )}
                  >
                    {t(`presetHints.${p}`)}
                  </span>
                </button>
              );
            })}
          </div>
          <button
            type="button"
            aria-expanded={customOpen}
            aria-controls={field("custom")}
            onClick={() => {
              setCustomOpen((o) => !o);
              if (!customOpen) setValue("preset", "custom");
            }}
            className="flex min-h-12 items-center justify-between gap-2 rounded-2xl border border-input border-dashed px-3.5 text-left font-semibold text-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring"
          >
            <span>{custom ? t("presets.custom") : t(`presets.${preset}`)}</span>
            <span className="flex items-center gap-1 text-pair-a-text">
              {t("form.customise")}
              <ChevronDownIcon
                aria-hidden="true"
                className={cn("size-4 transition-transform", customOpen && "rotate-180")}
              />
            </span>
          </button>
          {customOpen && (
            <div
              id={field("custom")}
              className="grid gap-4 rounded-2xl border bg-card p-4 sm:grid-cols-2"
            >
              <SelectField id={field("bestOf")} label={t("form.bestOf")} reg={register("bestOf")}>
                {(["1", "3", "5"] as const).map((n) => (
                  <option key={n} value={n}>
                    {t("form.bestOfValue", { count: Number(n) })}
                  </option>
                ))}
              </SelectField>
              <SelectField
                id={field("games")}
                label={t("form.gamesPerSet")}
                reg={register("gamesPerSet")}
              >
                <option value="6">6</option>
                <option value="4">4</option>
              </SelectField>
              <SelectField id={field("tb")} label={t("form.tieBreak")} reg={register("tieBreak")}>
                <option value="on">{t("form.tieBreakOn")}</option>
                <option value="off">{t("form.tieBreakOff")}</option>
              </SelectField>
              <SelectField
                id={field("deuce")}
                label={t("form.deuceMode")}
                reg={register("deuceMode")}
              >
                <option value="advantage">{t("deuce.advantage")}</option>
                <option value="golden_point">{t("deuce.golden_point")}</option>
                <option value="star_point">{t("deuce.star_point")}</option>
              </SelectField>
              <SelectField
                id={field("final")}
                label={t("form.finalSet")}
                reg={register("finalSet")}
              >
                <option value="standard">{t("finalSet.standard")}</option>
                <option value="advantage_set">{t("finalSet.advantage_set")}</option>
                <option value="match_tiebreak_10">
                  {t("finalSet.match_tiebreak", { points: 10 })}
                </option>
                <option value="match_tiebreak_7">
                  {t("finalSet.match_tiebreak", { points: 7 })}
                </option>
              </SelectField>
            </div>
          )}
        </section>

        <section className="flex flex-col gap-2.5" aria-labelledby={field("players-h")}>
          <h2 id={field("players-h")} className={HEADING}>
            {t("form.players")}
          </h2>
          <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-start gap-1.5">
            {(["A", "B"] as const).map((team) => (
              <div
                key={team}
                className={cn(
                  "flex flex-col gap-2 rounded-2xl border border-t-4 bg-card p-2.5",
                  team === "A" ? "border-t-pair-a" : "order-3 border-t-pair-b",
                )}
              >
                <span
                  className={cn(
                    "font-bold text-xs",
                    team === "A" ? "text-pair-a-text" : "text-pair-b-text",
                  )}
                >
                  {t(`form.pair${team}`)}
                </span>
                {(team === "A" ? (["a1", "a2"] as const) : (["b1", "b2"] as const)).map((s) => {
                  const p = byId.get(chosen[SLOTS.indexOf(s)] ?? "");
                  const meta = p ? playerMeta(t, p) : "";
                  const error = slotError(s)
                    ? t(`form.error.${slotError(s) === "distinct" ? "distinct" : "required"}`)
                    : undefined;
                  return (
                    <div key={s} className="flex flex-col gap-1">
                      <label htmlFor={field(s)} className="sr-only">
                        {t(`form.slot.${s}`)}
                      </label>
                      <NativeSelect
                        id={field(s)}
                        aria-invalid={error ? true : undefined}
                        aria-describedby={error ? `${field(s)}-error` : undefined}
                        className={cn(
                          "h-12 border-0 font-semibold",
                          team === "A" ? "bg-pair-a-soft" : "bg-pair-b-soft",
                        )}
                        {...register(s)}
                      >
                        <option value="">{t("form.choose")}</option>
                        {players?.map((pl) => (
                          <option key={pl.id} value={pl.id}>
                            {pl.displayName}
                          </option>
                        ))}
                      </NativeSelect>
                      {meta && <span className="px-1 text-muted-foreground text-xs">{meta}</span>}
                      {error && (
                        <p id={`${field(s)}-error`} className="px-1 text-destructive text-sm">
                          {error}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            ))}
            <span className="order-2 self-center px-0.5 font-bold font-display text-muted-foreground text-sm">
              {t("common.vs")}
            </span>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <Field id={field("guest")} label={t("form.guestName")} className="min-w-40 flex-1">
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
            <Button type="button" size="lg" variant="outline" onClick={() => void onAddGuest()}>
              {t("form.addGuest")}
            </Button>
            <Button type="button" size="lg" variant="ghost" onClick={() => setAdding(true)}>
              <UserPlusIcon />
              {t("players.add")}
            </Button>
          </div>
          <PlayerDialog
            open={adding}
            onOpenChange={setAdding}
            onSaved={(p) => fillEmptySlot(p.id)}
          />
        </section>

        <details className="group flex flex-col gap-2.5" open={hasDetails}>
          <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between rounded-2xl border bg-card px-3.5 outline-none focus-visible:ring-[3px] focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
            <span className={HEADING}>
              {t("form.details")}{" "}
              <span className="font-medium normal-case tracking-normal">
                · {t("form.optional")}
              </span>
            </span>
            <ChevronDownIcon
              aria-hidden="true"
              className="size-4 text-muted-foreground transition-transform group-open:rotate-180"
            />
          </summary>
          <div className="mt-2.5 grid gap-4 rounded-2xl border bg-card p-4 sm:grid-cols-2">
            <SelectField id={field("context")} label={t("form.context")} reg={register("context")}>
              <option value="friendly">{t("context.friendly")}</option>
              <option value="league">{t("context.league")}</option>
              <option value="tournament">{t("context.tournament")}</option>
            </SelectField>
            <div className="flex flex-col gap-1">
              <SelectField id={field("level")} label={t("l2.level")} reg={register("captureLevel")}>
                <option value="L1">{t("l2.levelL1")}</option>
                <option value="L2">{t("l2.levelL2")}</option>
                <option value="L3">{t("l2.levelL3")}</option>
              </SelectField>
              <p className="text-muted-foreground text-xs">{t("l2.levelHint")}</p>
            </div>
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
        </details>
      </div>

      <div className="sticky bottom-0 z-10 border-t bg-card px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-2">
          {missing > 0 && (
            <p className="text-center font-semibold text-[13px] text-muted-foreground">
              {t("form.missingPlayers", { count: missing })}
            </p>
          )}
          <Button type="submit" size="touch" disabled={formState.isSubmitting}>
            {submitLabel}
          </Button>
        </div>
      </div>
    </form>
  );
}

const HEADING = "font-bold text-[13px] text-muted-foreground uppercase tracking-wider";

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
  disabled = false,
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
