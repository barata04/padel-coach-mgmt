// The shadcn/ui chart container (ADR-015), trimmed to what the app uses: it sizes a Recharts
// chart to its box and exposes each series' colour as --color-<key> for the chart's marks.
import type { CSSProperties, ReactElement, ReactNode } from "react";
import { ResponsiveContainer } from "recharts";
import { cn } from "@/lib/utils";

export type ChartConfig = Record<string, { label: ReactNode; color: string }>;

export function ChartContainer({
  config,
  className,
  children,
  ...props
}: {
  config: ChartConfig;
  className?: string;
  children: ReactElement;
} & Omit<React.ComponentProps<"div">, "children">) {
  const vars = Object.fromEntries(
    Object.entries(config).map(([key, c]) => [`--color-${key}`, c.color]),
  ) as CSSProperties;
  return (
    <div
      data-slot="chart"
      className={cn(
        "aspect-video w-full text-xs [&_.recharts-cartesian-axis-tick_text]:fill-muted-foreground [&_.recharts-cartesian-grid_line]:stroke-border",
        className,
      )}
      style={vars}
      {...props}
    >
      <ResponsiveContainer>{children}</ResponsiveContainer>
    </div>
  );
}
