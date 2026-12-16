// Add or edit a player, with the optional profile (S3c D2). A guest can be a name alone and be
// completed later.
import { zodResolver } from "@hookform/resolvers/zod";
import {
  DOMINANT_HANDS,
  PLAYER_LEVELS,
  PlayerProfileFields,
  PREFERRED_SIDES,
} from "@padel-coach-mgmt/contracts";
import { useEffect, useId } from "react";
import { useForm } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import type { LocalPlayer } from "@/db/db";
import { db } from "@/db/db";
import { createPlayer, type PlayerDetails, updatePlayer } from "@/db/repo";

const optional = <T extends z.ZodType>(schema: T) =>
  z.union([z.literal(""), schema]).transform((v) => (v === "" ? undefined : v));

const PlayerForm = z.object({
  displayName: z.string().trim().min(1).max(60),
  isGuest: z.boolean(),
  fullName: optional(PlayerProfileFields.fullName),
  level: optional(z.enum(PLAYER_LEVELS.map(String) as [string, ...string[]])),
  preferredSide: optional(PlayerProfileFields.preferredSide),
  dominantHand: optional(PlayerProfileFields.dominantHand),
  club: optional(PlayerProfileFields.club),
});
type PlayerFormIn = z.input<typeof PlayerForm>;
type PlayerFormOut = z.output<typeof PlayerForm>;

const toForm = (p?: LocalPlayer): PlayerFormIn => ({
  displayName: p?.displayName ?? "",
  isGuest: p?.isGuest ?? false,
  fullName: p?.fullName ?? "",
  level: p?.level !== undefined ? String(p.level) : "",
  preferredSide: p?.preferredSide ?? "",
  dominantHand: p?.dominantHand ?? "",
  club: p?.club ?? "",
});

export const levelText = (level: number) => level.toFixed(1);

export function PlayerDialog({
  open,
  onOpenChange,
  player,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The player to edit; a new player when absent. */
  player?: LocalPlayer;
  onSaved?: (p: { id: string; displayName: string }) => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const form = useForm<PlayerFormIn, unknown, PlayerFormOut>({
    resolver: zodResolver(PlayerForm),
    defaultValues: toForm(player),
  });
  useEffect(() => {
    if (open) form.reset(toForm(player));
  }, [open, player, form]);

  async function onSubmit(v: PlayerFormOut) {
    const details: PlayerDetails = {
      displayName: v.displayName,
      isGuest: v.isGuest,
      ...(v.fullName ? { fullName: v.fullName } : {}),
      ...(v.level ? { level: Number(v.level) } : {}),
      ...(v.preferredSide ? { preferredSide: v.preferredSide } : {}),
      ...(v.dominantHand ? { dominantHand: v.dominantHand } : {}),
      ...(v.club ? { club: v.club } : {}),
    };
    if (player) {
      await updatePlayer(db, player.id, details);
      onSaved?.({ id: player.id, displayName: details.displayName });
    } else {
      const created = await createPlayer(db, details);
      onSaved?.(created);
    }
    onOpenChange(false);
  }

  const err = form.formState.errors;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent closeLabel={t("common.close")}>
        <DialogTitle>{t(player ? "players.editTitle" : "players.addTitle")}</DialogTitle>
        <DialogDescription>{t("players.profileHint")}</DialogDescription>
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            // The dialog is portalled, but React still bubbles its submit to a form around it
            // (the match form's "Add player").
            e.stopPropagation();
            void form.handleSubmit(onSubmit)(e);
          }}
          noValidate
        >
          <div className="grid gap-2">
            <Label htmlFor={`${id}-name`}>{t("players.name")}</Label>
            <Input
              id={`${id}-name`}
              maxLength={60}
              autoComplete="off"
              aria-invalid={!!err.displayName}
              {...form.register("displayName")}
            />
            {err.displayName && (
              <p className="text-destructive text-sm">{t("players.nameRequired")}</p>
            )}
          </div>
          <div className="grid gap-2">
            <Label htmlFor={`${id}-full`}>{t("players.fullName")}</Label>
            <Input
              id={`${id}-full`}
              maxLength={120}
              autoComplete="off"
              {...form.register("fullName")}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-2">
              <Label htmlFor={`${id}-level`}>{t("players.level")}</Label>
              <NativeSelect id={`${id}-level`} {...form.register("level")}>
                <option value="">{t("players.notSet")}</option>
                {PLAYER_LEVELS.map((l) => (
                  <option key={l} value={String(l)}>
                    {levelText(l)}
                  </option>
                ))}
              </NativeSelect>
            </div>
            <div className="grid gap-2">
              <Label htmlFor={`${id}-side`}>{t("players.side")}</Label>
              <NativeSelect id={`${id}-side`} {...form.register("preferredSide")}>
                <option value="">{t("players.notSet")}</option>
                {PREFERRED_SIDES.map((s) => (
                  <option key={s} value={s}>
                    {t(`players.sides.${s}`)}
                  </option>
                ))}
              </NativeSelect>
            </div>
            <div className="grid gap-2">
              <Label htmlFor={`${id}-hand`}>{t("players.hand")}</Label>
              <NativeSelect id={`${id}-hand`} {...form.register("dominantHand")}>
                <option value="">{t("players.notSet")}</option>
                {DOMINANT_HANDS.map((h) => (
                  <option key={h} value={h}>
                    {t(`players.hands.${h}`)}
                  </option>
                ))}
              </NativeSelect>
            </div>
            <div className="grid gap-2">
              <Label htmlFor={`${id}-club`}>{t("players.club")}</Label>
              <Input
                id={`${id}-club`}
                maxLength={80}
                autoComplete="off"
                {...form.register("club")}
              />
            </div>
          </div>
          <label className="flex min-h-11 items-center gap-3 text-base">
            <input
              type="checkbox"
              className="size-6 accent-primary"
              {...form.register("isGuest")}
            />
            {t("players.isGuest")}
          </label>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" size="lg" onClick={() => onOpenChange(false)}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" size="lg">
              {t("players.save")}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
