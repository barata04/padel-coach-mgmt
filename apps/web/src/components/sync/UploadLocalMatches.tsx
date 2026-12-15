// S3 D6: matches scored before sync existed stay on the device until the owner agrees, after
// signing in, to upload them.
import { useLiveQuery } from "dexie-react-hooks";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { db } from "@/db/db";
import { authClient } from "@/lib/auth-client";
import { useSyncStore } from "@/stores/sync";

export function UploadLocalMatches() {
  const { t, i18n } = useTranslation();
  const session = authClient.useSession();
  const dismissed = useSyncStore((s) => s.uploadPromptDismissed);
  const held = useLiveQuery(async () => {
    const matches = (await db.matches.toArray()).filter((m) => m.localOnly && !m.deletedAt);
    const names = new Map((await db.players.toArray()).map((p) => [p.id, p.displayName]));
    const pair = (ids: readonly string[]) => ids.map((id) => names.get(id) ?? "?").join(" / ");
    return matches
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((m) => ({
        id: m.id,
        title: `${pair(m.pairA)} vs ${pair(m.pairB)}`,
        createdAt: m.createdAt,
      }));
  });

  const open = !!session.data && !dismissed && !!held && held.length > 0;

  async function upload() {
    await db.matches
      .filter((m) => !!m.localOnly)
      .modify((m: { localOnly?: boolean }) => {
        delete m.localOnly;
      });
    useSyncStore.getState().requestSync();
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && useSyncStore.getState().dismissUploadPrompt()}>
      <DialogContent closeLabel={t("common.close")}>
        <DialogTitle>{t("upload.title", { count: held?.length ?? 0 })}</DialogTitle>
        <DialogDescription>{t("upload.body")}</DialogDescription>
        <ul
          className="flex max-h-64 flex-col gap-1 overflow-y-auto text-sm"
          data-testid="upload-list"
        >
          {held?.map((m) => (
            <li key={m.id} className="flex justify-between gap-2 border-b py-1">
              <span className="truncate">{m.title}</span>
              <span className="shrink-0 text-muted-foreground">
                {new Date(m.createdAt).toLocaleDateString(i18n.language)}
              </span>
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap justify-end gap-2">
          <Button
            variant="outline"
            size="touch"
            onClick={() => useSyncStore.getState().dismissUploadPrompt()}
          >
            {t("upload.notNow")}
          </Button>
          <Button size="touch" onClick={() => void upload()}>
            {t("upload.upload")}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
