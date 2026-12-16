// Small Courtside building blocks (S3c §3.1): pair identity, chips, sections and list cards.
import type { Team } from "@padel-coach-mgmt/scoring-engine";
import { type LucideIcon, UserRoundIcon } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/utils";

/** The pair's colour bar, shown beside its name everywhere (D5). */
export function PairBar({ team, className }: { team: Team; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-block w-1 shrink-0 self-stretch rounded-sm",
        team === "A" ? "bg-pair-a" : "bg-pair-b",
        className,
      )}
    />
  );
}

/** Up to two initials of a name: "Ana Costa" → "AC", "Ana" → "AN". */
export function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length >= 2) return `${words[0]?.[0] ?? ""}${words.at(-1)?.[0] ?? ""}`.toUpperCase();
  return (words[0] ?? "?").slice(0, 2).toUpperCase();
}

const AVATAR_TONES = [
  "bg-pair-a text-white",
  "bg-pair-b text-on-lime",
  "bg-night text-lime",
  "bg-pair-a-soft text-pair-a-text",
  "bg-pair-b-soft text-pair-b-text",
] as const;

/** A round avatar with initials, in the pair's colour or a stable tone from the name. */
export function Initials({
  name,
  team,
  className,
}: {
  name: string;
  team?: Team;
  className?: string;
}) {
  const tone =
    team === "A"
      ? AVATAR_TONES[0]
      : team === "B"
        ? AVATAR_TONES[1]
        : AVATAR_TONES[[...name].reduce((n, c) => n + c.charCodeAt(0), 0) % AVATAR_TONES.length];
  return (
    <span
      aria-hidden="true"
      className={cn(
        "grid size-11 shrink-0 place-items-center rounded-full font-bold text-sm",
        tone,
        className,
      )}
    >
      {name.trim() ? initialsOf(name) : <UserRoundIcon className="size-1/2" />}
    </span>
  );
}

export type ChipTone = "neutral" | "success" | "warn" | "danger" | "lime" | "night";

const CHIP_TONES: Record<ChipTone, string> = {
  neutral: "bg-raised text-foreground",
  success: "bg-success-soft text-success-text",
  warn: "bg-warn-soft text-warn-text",
  danger: "bg-destructive text-white",
  lime: "bg-lime text-on-lime",
  night: "bg-night-raised text-lime",
};

/** A status chip: always an icon with words, never colour alone (S3c §3.1). */
export function Chip({
  tone = "neutral",
  icon: Icon,
  children,
  className,
  ...props
}: { tone?: ChipTone; icon?: LucideIcon; children: ReactNode } & ComponentProps<"span">) {
  return (
    <span
      className={cn(
        "inline-flex h-7 w-fit shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 font-semibold text-xs",
        CHIP_TONES[tone],
        className,
      )}
      {...props}
    >
      {Icon && <Icon className="size-3.5 shrink-0" aria-hidden="true" />}
      {children}
    </span>
  );
}

/** A section with a small uppercase heading and an optional link or action on the right. */
export function Section({
  title,
  aside,
  children,
  className,
  headingId,
}: {
  title: ReactNode;
  aside?: ReactNode;
  children: ReactNode;
  className?: string;
  headingId?: string;
}) {
  return (
    <section className={cn("flex flex-col gap-2.5", className)} aria-labelledby={headingId}>
      <div className="mx-1 flex items-baseline justify-between gap-2">
        <h2
          id={headingId}
          className="font-bold text-[13px] text-muted-foreground uppercase tracking-wider"
        >
          {title}
        </h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

/** A white card whose rows are split by thin lines. */
export function ListCard({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      className={cn(
        "flex flex-col divide-y divide-border overflow-hidden rounded-2xl border bg-card text-card-foreground",
        className,
      )}
      {...props}
    />
  );
}

/** A number with its label, as on the Home and Profile counts. */
export function StatTile({
  label,
  value,
  note,
  className,
  testId,
}: {
  label: ReactNode;
  value: ReactNode;
  note?: ReactNode;
  className?: string;
  testId?: string;
}) {
  return (
    <div
      data-testid={testId}
      className={cn("flex flex-col gap-0.5 rounded-2xl border bg-card px-3.5 py-3", className)}
    >
      <span className="font-semibold text-[13px] text-muted-foreground">{label}</span>
      <span className="font-bold font-display text-3xl tabular-nums tracking-tight">{value}</span>
      {note && <span className="font-bold text-xs">{note}</span>}
    </div>
  );
}

/** A big page title in the display face. */
export function PageTitle({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <h1
      className={cn(
        "min-w-0 truncate font-bold font-display text-[28px] leading-tight tracking-tight",
        className,
      )}
    >
      {children}
    </h1>
  );
}
