// The app shell around the overview screens (S3c §3.2): tabs on phones and tablets, a sidebar
// on laptops, and the live-score bar. The scorer and the forms are full-screen, outside it.
import { createFileRoute, Outlet, useNavigate } from "@tanstack/react-router";
import { LiveBar } from "@/components/shell/LiveBar";
import { Sidebar } from "@/components/shell/Sidebar";
import { TabBar } from "@/components/shell/TabBar";
import { liveMatchOf } from "@/hooks/useLiveMatch";
import { useMatchList } from "@/hooks/useMatchList";
import { useShortcuts } from "@/hooks/useShortcuts";

export const Route = createFileRoute("/_tabs")({
  component: Tabs,
});

function Tabs() {
  const live = liveMatchOf(useMatchList());
  const navigate = useNavigate();
  useShortcuts({ KeyN: () => void navigate({ to: "/matches/new" }) });
  return (
    <div className="flex min-h-dvh">
      <Sidebar live={live} className="hidden xl:flex" />
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex flex-1 flex-col">
          <Outlet />
        </div>
        <div className="sticky bottom-0 z-20 xl:hidden">
          {live && <LiveBar live={live} />}
          <TabBar />
        </div>
      </div>
    </div>
  );
}
