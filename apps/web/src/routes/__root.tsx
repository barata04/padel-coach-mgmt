import type { QueryClient } from "@tanstack/react-query";
import { createRootRouteWithContext, Outlet, useRouterState } from "@tanstack/react-router";
import { useEffect } from "react";
import { UploadLocalMatches } from "@/components/sync/UploadLocalMatches";
import { usePersistentStorage } from "@/hooks/usePersistentStorage";
import { useSync } from "@/hooks/useSync";
import i18n from "@/i18n";
import { useSettings } from "@/stores/settings";

export interface RouterContext {
  queryClient: QueryClient;
}

export const Route = createRootRouteWithContext<RouterContext>()({
  component: Root,
});

/** Public pages (S5 /live/:shareId): no account, so no sync, storage or upload prompt. */
const isPublicPath = (path: string) => path.startsWith("/live/") || path.startsWith("/t/");

function Root() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  if (isPublicPath(pathname)) {
    return (
      <main className="flex min-h-dvh flex-col">
        <Outlet />
      </main>
    );
  }
  return <AppShell />;
}

function AppShell() {
  const theme = useSettings((s) => s.theme);
  const language = useSettings((s) => s.language);
  usePersistentStorage();
  useSync();

  useEffect(() => {
    const system = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () =>
      document.documentElement.classList.toggle(
        "dark",
        theme === "dark" || (theme === "auto" && system.matches),
      );
    apply();
    if (theme !== "auto") return;
    system.addEventListener("change", apply);
    return () => system.removeEventListener("change", apply);
  }, [theme]);

  useEffect(() => {
    document.documentElement.lang = language;
    if (i18n.language !== language) void i18n.changeLanguage(language);
  }, [language]);

  return (
    <main className="flex min-h-dvh flex-col">
      <Outlet />
      <UploadLocalMatches />
    </main>
  );
}
