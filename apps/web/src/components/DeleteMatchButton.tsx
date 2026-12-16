import { Trash2Icon } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { db } from "@/db/db";
import { deleteMatch } from "@/db/repo";

/** Deleting is outside play, so it asks for confirmation (S2 D3 only rules out dialogs in play). */
export function DeleteMatchButton({
  matchId,
  onDeleted,
}: {
  matchId: string;
  onDeleted?: () => void;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        size="touch"
        variant="ghost"
        className="text-destructive"
        onClick={() => setOpen(true)}
      >
        <Trash2Icon />
        {t("home.delete")}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent closeLabel={t("common.close")}>
          <DialogTitle>{t("home.deleteTitle")}</DialogTitle>
          <DialogDescription>{t("home.deleteBody")}</DialogDescription>
          <div className="flex flex-wrap justify-end gap-2">
            <DialogClose asChild>
              <Button size="touch" variant="outline">
                {t("common.cancel")}
              </Button>
            </DialogClose>
            <Button
              size="touch"
              variant="destructive"
              onClick={() =>
                void deleteMatch(db, matchId).then(() => {
                  setOpen(false);
                  onDeleted?.();
                })
              }
            >
              {t("home.delete")}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
