import type { CaptureLevel } from "@padel-coach-mgmt/contracts";
import type { MatchEndReason, PlayerRef, Side, Team } from "@padel-coach-mgmt/scoring-engine";
import { Link } from "@tanstack/react-router";
import { MenuIcon } from "lucide-react";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { ShareLiveDialog } from "@/components/live/ShareLiveDialog";
import { SettingsDialog } from "@/components/settings/SettingsDialog";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";

export type DialogName = "end" | "settings" | "help" | "share" | null;

export function MatchMenu({
  matchId,
  open,
  onOpenChange,
  live,
  names,
  sideA,
  captureLevel,
  onCaptureLevel,
  onExport,
  onPositions,
  onCorrectSides,
  onEnd,
  dialog,
  onDialogChange,
}: {
  matchId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  live: boolean;
  names: Record<PlayerRef, string>;
  sideA: Side | null;
  captureLevel: CaptureLevel;
  onCaptureLevel: (level: CaptureLevel) => void;
  onExport: () => void;
  /** Change who plays drive and revés; only at a set's start (S9 D2). */
  onPositions?: (() => void) | undefined;
  onCorrectSides: (sideA: Side) => void;
  onEnd: (reason: MatchEndReason, winner?: Team) => void;
  dialog: DialogName;
  onDialogChange: (d: DialogName) => void;
}) {
  const { t } = useTranslation();
  const close = (o: boolean) => !o && onDialogChange(null);
  return (
    <>
      <DropdownMenu open={open} onOpenChange={onOpenChange}>
        <DropdownMenuTrigger asChild>
          <Button
            variant="outline"
            size="iconTouch"
            className="border-border bg-card"
            aria-label={t("menu.title")}
          >
            <MenuIcon />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={() => onDialogChange("share")}>
            {t("share.title")}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={onExport}>{t("menu.export")}</DropdownMenuItem>
          {live && sideA && (
            <DropdownMenuItem onSelect={() => onCorrectSides(sideA === "left" ? "right" : "left")}>
              {t("menu.correctSides")}
            </DropdownMenuItem>
          )}
          {live &&
            (["L1", "L2", "L3"] as const)
              .filter((level) => level !== captureLevel)
              .map((level) => (
                <DropdownMenuItem key={level} onSelect={() => onCaptureLevel(level)}>
                  {t(`l2.switchTo${level}`)}
                </DropdownMenuItem>
              ))}
          {live && onPositions && (
            <DropdownMenuItem onSelect={onPositions}>{t("positions.menu")}</DropdownMenuItem>
          )}
          {live && (
            <DropdownMenuItem onSelect={() => onDialogChange("end")}>
              {t("menu.end")}
            </DropdownMenuItem>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => onDialogChange("settings")}>
            {t("settings.title")}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => onDialogChange("help")}>
            {t("help.title")}
          </DropdownMenuItem>
          <DropdownMenuItem asChild>
            <Link to="/">{t("menu.matches")}</Link>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <EndMatchDialog open={dialog === "end"} onOpenChange={close} names={names} onEnd={onEnd} />
      <SettingsDialog open={dialog === "settings"} onOpenChange={close} />
      <ShareLiveDialog matchId={matchId} open={dialog === "share"} onOpenChange={close} />
      <ShortcutHelp open={dialog === "help"} onOpenChange={close} />
    </>
  );
}

function EndMatchDialog({
  open,
  onOpenChange,
  names,
  onEnd,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  names: Record<PlayerRef, string>;
  onEnd: (reason: MatchEndReason, winner?: Team) => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const [reason, setReason] = useState<MatchEndReason>("retired");
  const [winner, setWinner] = useState<Team | "">("");
  const winnerRequired = reason === "retired" || reason === "walkover";
  const pair = (team: Team) => `${names[`${team}1`]} / ${names[`${team}2`]}`;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent closeLabel={t("common.close")}>
        <DialogTitle>{t("end.title")}</DialogTitle>
        <DialogDescription>{t("end.description")}</DialogDescription>
        <div className="grid gap-2">
          <Label htmlFor={`${id}-reason`}>{t("end.reason")}</Label>
          <NativeSelect
            id={`${id}-reason`}
            value={reason}
            onChange={(e) => setReason(e.target.value as MatchEndReason)}
          >
            {(["retired", "walkover", "abandoned", "time_limit"] as const).map((r) => (
              <option key={r} value={r}>
                {t(`endReason.${r}`)}
              </option>
            ))}
          </NativeSelect>
        </div>
        <div className="grid gap-2">
          <Label htmlFor={`${id}-winner`}>{t("end.winner")}</Label>
          <NativeSelect
            id={`${id}-winner`}
            value={winner}
            onChange={(e) => setWinner(e.target.value as Team | "")}
          >
            <option value="">{winnerRequired ? t("end.chooseWinner") : t("end.noWinner")}</option>
            <option value="A">{pair("A")}</option>
            <option value="B">{pair("B")}</option>
          </NativeSelect>
        </div>
        <div className="flex flex-wrap justify-end gap-2">
          <DialogClose asChild>
            <Button size="touch" variant="outline">
              {t("common.cancel")}
            </Button>
          </DialogClose>
          <Button
            size="touch"
            variant="destructive"
            disabled={winnerRequired && !winner}
            onClick={() => {
              onEnd(reason, winner || undefined);
              onOpenChange(false);
            }}
          >
            {t("end.confirm")}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

const SHORTCUTS = [
  ["←", "help.pointA"],
  ["→", "help.pointB"],
  ["Z / ⌫", "help.undo"],
  ["Y", "help.redo"],
  ["1 / 2", "help.choose"],
  ["Enter", "help.changeEnds"],
  ["W / F / U / A / D", "help.l2Outcome"],
  ["J / K", "help.l2Player"],
  ["1–7", "help.l3Pick"],
  ["Esc", "help.menu"],
  ["?", "help.help"],
] as const;

export function ShortcutHelp({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent closeLabel={t("common.close")}>
        <DialogTitle>{t("help.title")}</DialogTitle>
        <DialogDescription>{t("help.description")}</DialogDescription>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2">
          {SHORTCUTS.map(([key, label]) => (
            <div key={key} className="contents">
              <dt>
                <kbd className="rounded border bg-secondary px-2 py-0.5 font-mono">{key}</kbd>
              </dt>
              <dd>{t(label)}</dd>
            </div>
          ))}
        </dl>
      </DialogContent>
    </Dialog>
  );
}
