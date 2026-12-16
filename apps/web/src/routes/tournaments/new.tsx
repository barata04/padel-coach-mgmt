// A new tournament (S8a): details, the pairs and their seeds (prefilled from the players' levels,
// S8 D5), then a preview of the draw that can be redrawn within seed pots or adjusted by swapping
// two pairs, before it is created. Everything is local first and syncs later (S8 D2).
import { zodResolver } from "@hookform/resolvers/zod";
import { PRESETS, type PresetId } from "@padel-coach-mgmt/scoring-engine";
import { createDraw, type Draw, swapEntries } from "@padel-coach-mgmt/tournaments";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useLiveQuery } from "dexie-react-hooks";
import { PlusIcon, ShuffleIcon, Trash2Icon } from "lucide-react";
import { useId, useMemo, useState } from "react";
import { useFieldArray, useForm } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { z } from "zod";
import { AppHeader } from "@/components/AppHeader";
import { ListCard, Section } from "@/components/courtside/bits";
import { Bracket } from "@/components/tournaments/Bracket";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { db } from "@/db/db";
import { createTournament, WALKOVER_SETS } from "@/db/tournaments";
import { PRESET_IDS } from "@/domain/format";
import { newId } from "@/domain/ids";
import { ownerView } from "@/domain/tournament";

export const Route = createFileRoute("/tournaments/new")({
  component: NewTournament,
});

const FORMATS = ["groups_knockout", "round_robin", "single_elim"] as const;

const Schema = z.object({
  name: z.string().trim().min(1).max(80),
  venue: z.string().max(80),
  startsOn: z.string(),
  courts: z.string().max(400),
  format: z.enum(FORMATS),
  preset: z.custom<PresetId>((v) => PRESET_IDS.includes(v as PresetId)),
  groupCount: z.coerce.number<string | number>().int().min(1).max(16),
  qualifiersPerGroup: z.coerce.number<string | number>().int().min(1).max(2),
  pairs: z
    .array(
      z.object({
        entryId: z.string(),
        p1: z.string().min(1),
        p2: z.string().min(1),
        seed: z.coerce.number<string | number>().int().min(1).max(64),
      }),
    )
    .min(2)
    .max(64),
});
type Values = z.input<typeof Schema>;

/** A small seeded generator, so a redraw is repeatable while the page is open. */
function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const emptyPair = (seed: number) => ({ entryId: newId(), p1: "", p2: "", seed });

function NewTournament() {
  const { t } = useTranslation();
  const id = useId();
  const navigate = useNavigate();
  const players = useLiveQuery(() =>
    db.players
      .orderBy("displayName")
      .filter((p) => !p.deletedAt)
      .toArray(),
  );
  const form = useForm<Values>({
    resolver: zodResolver(Schema),
    defaultValues: {
      name: "",
      venue: "",
      startsOn: "",
      courts: "",
      format: "groups_knockout",
      preset: "CLUB_STANDARD",
      groupCount: 2,
      qualifiersPerGroup: 2,
      pairs: [emptyPair(1), emptyPair(2), emptyPair(3), emptyPair(4)],
    },
  });
  const { register, handleSubmit, watch, setValue, getValues, formState } = form;
  const pairs = useFieldArray({ control: form.control, name: "pairs" });
  const values = watch();
  const [redraw, setRedraw] = useState(0);
  const [swaps, setSwaps] = useState<[string, string][]>([]);
  const [swapA, setSwapA] = useState("");
  const [swapB, setSwapB] = useState("");

  const names = useMemo(
    () => new Map((players ?? []).map((p) => [p.id, p.displayName])),
    [players],
  );
  const pairName = (p: { p1: string; p2: string }) =>
    `${names.get(p.p1) ?? "?"} / ${names.get(p.p2) ?? "?"}`;

  // Inputs that change the draw: a change resets redraws and swaps.
  const drawKey = JSON.stringify([
    values.format,
    values.groupCount,
    values.qualifiersPerGroup,
    values.pairs.map((p) => [p.entryId, p.p1, p.p2, p.seed]),
  ]);
  const [lastKey, setLastKey] = useState(drawKey);
  if (lastKey !== drawKey) {
    setLastKey(drawKey);
    setRedraw(0);
    setSwaps([]);
  }

  const preview = useMemo((): { draw: Draw } | { error: string } => {
    const complete = values.pairs.filter((p) => p.p1 && p.p2);
    if (complete.length < values.pairs.length || complete.length < 2) {
      return { error: "tournaments.errors.pairs" };
    }
    const ids = complete.flatMap((p) => [p.p1, p.p2]);
    if (new Set(ids).size !== ids.length) return { error: "tournaments.errors.duplicate" };
    const seeds = complete.map((p) => Number(p.seed));
    if (new Set(seeds).size !== seeds.length) return { error: "tournaments.errors.seeds" };
    try {
      let draw = createDraw({
        format: values.format,
        entries: complete.map((p) => ({
          id: p.entryId,
          players: [p.p1, p.p2] as const,
          seed: Number(p.seed),
        })),
        groupCount: Number(values.groupCount),
        qualifiersPerGroup: Number(values.qualifiersPerGroup),
        ...(redraw ? { random: mulberry32(redraw) } : {}),
      });
      for (const [x, y] of swaps) draw = swapEntries(draw, x, y);
      return { draw };
    } catch {
      return { error: "tournaments.errors.groups" };
    }
  }, [values.pairs, values.format, values.groupCount, values.qualifiersPerGroup, redraw, swaps]);

  const view = useMemo(
    () => ("draw" in preview ? ownerView(preview.draw, new Map(), names, WALKOVER_SETS) : null),
    [preview, names],
  );

  function seedByLevel() {
    const level = (pid: string) => players?.find((p) => p.id === pid)?.level;
    const avg = (p: Values["pairs"][number]) => {
      const ls = [level(p.p1), level(p.p2)].filter((l): l is number => l !== undefined);
      return ls.length ? ls.reduce((a, b) => a + b, 0) / ls.length : -1;
    };
    const order = getValues("pairs")
      .map((p, i) => ({ i, v: avg(p) }))
      .sort((a, b) => b.v - a.v || a.i - b.i);
    for (const [rank, { i }] of order.entries()) {
      setValue(`pairs.${i}.seed`, rank + 1, { shouldDirty: true });
    }
  }

  async function onSubmit(v: Values) {
    if (!("draw" in preview)) return;
    const created = await createTournament(db, {
      name: v.name,
      matchFormat: PRESETS[v.preset as PresetId],
      venue: v.venue,
      ...(v.startsOn ? { startsOn: v.startsOn } : {}),
      courts: v.courts
        .split(",")
        .map((c) => c.trim())
        .filter(Boolean),
      draw: preview.draw,
    });
    await navigate({
      to: "/tournaments/$tournamentId",
      params: { tournamentId: created.id },
      replace: true,
    });
  }

  const groupsKnockout = values.format === "groups_knockout";
  const maxGroups = Math.max(2, Math.floor(values.pairs.length / 3));

  return (
    <div className="flex min-h-dvh flex-col">
      <AppHeader title={t("tournaments.newTitle")} back="/tournaments" />
      <form
        onSubmit={handleSubmit(onSubmit)}
        className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 pb-28"
        noValidate
      >
        <Section title={t("tournaments.details")}>
          <div className="grid gap-3 rounded-2xl border bg-card p-4 sm:grid-cols-2">
            <Label className="grid gap-1.5 sm:col-span-2">
              {t("tournaments.name")}
              <Input {...register("name")} aria-invalid={!!formState.errors.name} />
            </Label>
            <Label className="grid gap-1.5">
              {t("tournaments.format")}
              <NativeSelect {...register("format")}>
                {FORMATS.map((f) => (
                  <option key={f} value={f}>
                    {t(`tournaments.formats.${f}`)}
                  </option>
                ))}
              </NativeSelect>
            </Label>
            <Label className="grid gap-1.5">
              {t("tournaments.matchFormat")}
              <NativeSelect {...register("preset")}>
                {PRESET_IDS.map((p) => (
                  <option key={p} value={p}>
                    {t(`presetsShort.${p}`)}
                  </option>
                ))}
              </NativeSelect>
            </Label>
            {groupsKnockout && (
              <>
                <Label className="grid gap-1.5">
                  {t("tournaments.groupCount")}
                  <NativeSelect {...register("groupCount")}>
                    {Array.from({ length: maxGroups - 1 }, (_, i) => i + 2).map((n) => (
                      <option key={n} value={n}>
                        {n}
                      </option>
                    ))}
                  </NativeSelect>
                </Label>
                <Label className="grid gap-1.5">
                  {t("tournaments.qualifiers")}
                  <NativeSelect {...register("qualifiersPerGroup")}>
                    <option value={1}>{t("tournaments.topN", { count: 1 })}</option>
                    <option value={2}>{t("tournaments.topN", { count: 2 })}</option>
                  </NativeSelect>
                </Label>
              </>
            )}
            <Label className="grid gap-1.5">
              {t("tournaments.venue")}
              <Input {...register("venue")} />
            </Label>
            <Label className="grid gap-1.5">
              {t("tournaments.startsOn")}
              <Input type="date" {...register("startsOn")} />
            </Label>
            <Label className="grid gap-1.5 sm:col-span-2">
              {t("tournaments.courts")}
              <Input {...register("courts")} placeholder={t("tournaments.courtsHint")} />
            </Label>
          </div>
        </Section>

        <Section
          title={t("tournaments.pairsTitle", { count: pairs.fields.length })}
          aside={
            <Button type="button" variant="outline" size="sm" onClick={seedByLevel}>
              {t("tournaments.seedByLevel")}
            </Button>
          }
        >
          <ListCard>
            {pairs.fields.map((f, i) => (
              <fieldset
                key={f.id}
                className="grid grid-cols-[1fr_1fr_4.5rem_auto] items-end gap-2 p-3"
                data-testid="pair-row"
              >
                <legend className="sr-only">{t("tournaments.pairN", { n: i + 1 })}</legend>
                <Label className="grid gap-1 text-xs">
                  {t("tournaments.player1")}
                  <NativeSelect {...register(`pairs.${i}.p1`)}>
                    <option value="">{t("tournaments.choose")}</option>
                    {players?.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.displayName}
                      </option>
                    ))}
                  </NativeSelect>
                </Label>
                <Label className="grid gap-1 text-xs">
                  {t("tournaments.player2")}
                  <NativeSelect {...register(`pairs.${i}.p2`)}>
                    <option value="">{t("tournaments.choose")}</option>
                    {players?.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.displayName}
                      </option>
                    ))}
                  </NativeSelect>
                </Label>
                <Label className="grid gap-1 text-xs">
                  {t("tournaments.seed")}
                  <Input
                    type="number"
                    min={1}
                    max={64}
                    inputMode="numeric"
                    {...register(`pairs.${i}.seed`)}
                  />
                </Label>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={t("tournaments.removePair", { n: i + 1 })}
                  disabled={pairs.fields.length <= 2}
                  onClick={() => pairs.remove(i)}
                >
                  <Trash2Icon />
                </Button>
              </fieldset>
            ))}
          </ListCard>
          <Button
            type="button"
            variant="outline"
            onClick={() => pairs.append(emptyPair(pairs.fields.length + 1))}
            disabled={pairs.fields.length >= 64}
          >
            <PlusIcon />
            {t("tournaments.addPair")}
          </Button>
        </Section>

        <Section
          title={t("tournaments.preview")}
          aside={
            view && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setRedraw((r) => r + 1)}
              >
                <ShuffleIcon />
                {t("tournaments.redraw")}
              </Button>
            )
          }
        >
          {"error" in preview ? (
            <p className="rounded-2xl border bg-card p-4 text-muted-foreground" role="status">
              {t(preview.error as "tournaments.errors.pairs")}
            </p>
          ) : (
            view && (
              <div className="flex flex-col gap-4" data-testid="draw-preview">
                {view.draw.groups.length > 0 && (
                  <div className="grid gap-3 sm:grid-cols-2">
                    {view.draw.groups.map((g) => (
                      <div
                        key={g.id}
                        className="rounded-2xl border bg-card p-3"
                        data-testid="preview-group"
                      >
                        <h3 className="mb-1 font-bold">
                          {view.draw.groups.length > 1
                            ? t("tournaments.group", { name: g.name })
                            : t("tournaments.standings")}
                        </h3>
                        <ol className="list-decimal pl-5 text-sm">
                          {g.entryIds.map((e) => (
                            <li key={e}>{view.entryName(e)}</li>
                          ))}
                        </ol>
                      </div>
                    ))}
                  </div>
                )}
                {values.format === "single_elim" && <Bracket view={view} />}
                <fieldset className="grid gap-2 rounded-2xl border bg-card p-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
                  <legend className="sr-only">{t("tournaments.swap")}</legend>
                  <Label htmlFor={`${id}-swap-a`} className="sr-only">
                    {t("tournaments.swapFirst")}
                  </Label>
                  <NativeSelect
                    id={`${id}-swap-a`}
                    value={swapA}
                    onChange={(e) => setSwapA(e.target.value)}
                  >
                    <option value="">{t("tournaments.swapFirst")}</option>
                    {values.pairs.map((p) => (
                      <option key={p.entryId} value={p.entryId}>
                        {pairName(p)}
                      </option>
                    ))}
                  </NativeSelect>
                  <Label htmlFor={`${id}-swap-b`} className="sr-only">
                    {t("tournaments.swapSecond")}
                  </Label>
                  <NativeSelect
                    id={`${id}-swap-b`}
                    value={swapB}
                    onChange={(e) => setSwapB(e.target.value)}
                  >
                    <option value="">{t("tournaments.swapSecond")}</option>
                    {values.pairs.map((p) => (
                      <option key={p.entryId} value={p.entryId}>
                        {pairName(p)}
                      </option>
                    ))}
                  </NativeSelect>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={!swapA || !swapB || swapA === swapB}
                    onClick={() => {
                      setSwaps((s) => [...s, [swapA, swapB]]);
                      setSwapA("");
                      setSwapB("");
                    }}
                  >
                    {t("tournaments.swap")}
                  </Button>
                </fieldset>
              </div>
            )
          )}
        </Section>

        <div className="fixed inset-x-0 bottom-0 border-t bg-background/95 p-3 backdrop-blur">
          <div className="mx-auto max-w-3xl">
            <Button
              type="submit"
              variant="lime"
              size="lg"
              className="w-full"
              disabled={!("draw" in preview) || formState.isSubmitting}
            >
              {t("tournaments.create")}
            </Button>
          </div>
        </div>
      </form>
    </div>
  );
}
