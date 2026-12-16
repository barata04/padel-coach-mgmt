// The bottom tab bar on phones and tablets (S3c §3.2). Each item is at least 64 px tall.
import { Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";
import { NAV } from "./nav";

export function TabBar({ className }: { className?: string }) {
  const { t } = useTranslation();
  return (
    <nav
      aria-label={t("tabs.label")}
      className={cn(
        "grid grid-cols-4 border-t bg-card px-2 pt-1.5 pb-[max(0.5rem,env(safe-area-inset-bottom))]",
        className,
      )}
    >
      {NAV.map(({ to, label, icon: Icon }) => (
        <Link
          key={to}
          to={to}
          activeOptions={{ exact: to === "/" }}
          className="group flex min-h-16 flex-col items-center justify-center gap-1 rounded-xl font-medium text-muted-foreground text-xs outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 data-[status=active]:font-bold data-[status=active]:text-foreground"
        >
          <span
            className={cn(
              "grid h-8 w-14 place-items-center rounded-full",
              "group-data-[status=active]:bg-lime group-data-[status=active]:text-on-lime",
            )}
          >
            <Icon className="size-5" aria-hidden="true" />
          </span>
          {t(label)}
        </Link>
      ))}
    </nav>
  );
}
