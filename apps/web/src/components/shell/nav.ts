import {
  CalendarDaysIcon,
  HouseIcon,
  type LucideIcon,
  UserRoundIcon,
  UsersIcon,
} from "lucide-react";

export interface NavEntry {
  readonly to: "/" | "/matches" | "/players" | "/profile";
  readonly label: "tabs.home" | "tabs.matches" | "tabs.players" | "tabs.profile";
  readonly icon: LucideIcon;
}

/** The four tabs (S3c D3); Tournaments and Teams join in S8 and S9. */
export const NAV: readonly NavEntry[] = [
  { to: "/", label: "tabs.home", icon: HouseIcon },
  { to: "/matches", label: "tabs.matches", icon: CalendarDaysIcon },
  { to: "/players", label: "tabs.players", icon: UsersIcon },
  { to: "/profile", label: "tabs.profile", icon: UserRoundIcon },
];
