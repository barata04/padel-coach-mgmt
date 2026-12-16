// The header of full-screen pages outside the tabs (S3c §3.2): back, a title in the display
// face, optional actions and the sync status. Preferences moved to Profile.
import { useRouter } from "@tanstack/react-router";
import { ArrowLeftIcon } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { SyncStatus } from "@/components/sync/SyncStatus";
import { Button } from "@/components/ui/button";

export function AppHeader({
  title,
  back,
  actions,
}: {
  title: string;
  /** Where Back goes when there is no page to go back to (a deep link). */
  back: "/" | "/players" | "/matches" | "/tournaments";
  actions?: ReactNode;
}) {
  const { t } = useTranslation();
  const router = useRouter();
  return (
    <header className="sticky top-0 z-10 flex min-h-16 items-center gap-2 bg-background/95 px-3 py-2 backdrop-blur">
      <Button
        variant="ghost"
        size="icon"
        aria-label={t("nav.back")}
        onClick={() =>
          window.history.length > 1 ? router.history.back() : void router.navigate({ to: back })
        }
      >
        <ArrowLeftIcon />
      </Button>
      <h1 className="min-w-0 flex-1 truncate font-bold font-display text-[22px]">{title}</h1>
      {actions}
      <SyncStatus compact />
    </header>
  );
}
