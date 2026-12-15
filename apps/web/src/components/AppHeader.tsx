import { Link } from "@tanstack/react-router";
import { ArrowLeftIcon, SettingsIcon } from "lucide-react";
import { type ReactNode, useState } from "react";
import { useTranslation } from "react-i18next";
import { SettingsDialog } from "@/components/settings/SettingsDialog";
import { SyncStatus } from "@/components/sync/SyncStatus";
import { Button } from "@/components/ui/button";

export function AppHeader({
  title,
  back,
  actions,
}: {
  title: string;
  /** Route to go back to; omitted on the home screen. */
  back?: "/" | "/players";
  actions?: ReactNode;
}) {
  const { t } = useTranslation();
  const [settingsOpen, setSettingsOpen] = useState(false);
  return (
    <header className="sticky top-0 z-10 flex items-center gap-2 border-b bg-background/95 px-3 py-2 backdrop-blur">
      {back && (
        <Button asChild variant="ghost" size="iconTouch">
          <Link to={back} aria-label={t("nav.back")}>
            <ArrowLeftIcon />
          </Link>
        </Button>
      )}
      <h1 className="min-w-0 flex-1 truncate font-bold text-xl">{title}</h1>
      {actions}
      <SyncStatus />
      <Button
        variant="ghost"
        size="iconTouch"
        aria-label={t("settings.title")}
        onClick={() => setSettingsOpen(true)}
      >
        <SettingsIcon />
      </Button>
      <SettingsDialog open={settingsOpen} onOpenChange={setSettingsOpen} />
    </header>
  );
}
