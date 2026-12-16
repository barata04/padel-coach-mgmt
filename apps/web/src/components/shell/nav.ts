import {
  CalendarDaysIcon,
  HouseIcon,
  type LucideIcon,
  TrophyIcon,
  UserRoundIcon,
  UsersIcon,
} from "lucide-react";

export interface NavEntry {
  readonly to: "/" | "/matches" | "/tournaments" | "/players" | "/profile";
  readonly label:
    | "tabs.home"
    | "tabs.matches"
    | "tabs.tournaments"
    | "tabs.players"
    | "tabs.profile";
  readonly icon: LucideIcon;
}

/** The five tabs (S3c D3, S8 D8); Teams joins in S9. */
export const NAV: readonly NavEntry[] = [
  { to: "/", label: "tabs.home", icon: HouseIcon },
  { to: "/matches", label: "tabs.matches", icon: CalendarDaysIcon },
  { to: "/tournaments", label: "tabs.tournaments", icon: TrophyIcon },
  { to: "/players", label: "tabs.players", icon: UsersIcon },
  { to: "/profile", label: "tabs.profile", icon: UserRoundIcon },
];
