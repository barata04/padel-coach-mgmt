// "+ New match" on every overview screen (S3c §3.2). Laptops have it in the sidebar instead.
import { Link } from "@tanstack/react-router";
import { PlusIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";

export function NewMatchLink({ lime = true }: { lime?: boolean }) {
  const { t } = useTranslation();
  return (
    <Button asChild variant={lime ? "lime" : "outline"} size="icon" className="xl:hidden">
      <Link to="/matches/new" aria-label={t("home.newMatch")}>
        <PlusIcon />
      </Link>
    </Button>
  );
}
