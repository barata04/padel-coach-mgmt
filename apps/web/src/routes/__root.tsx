import type { QueryClient } from "@tanstack/react-query";
import { createRootRouteWithContext, Outlet } from "@tanstack/react-router";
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

function Root() {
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
