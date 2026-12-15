import * as React from "react";

import { cn } from "@/lib/utils";

export type KpiTone =
  | "neutral"
  | "mx"
  | "success"
  | "info"
  | "warning"
  | "destructive";

const iconToneClasses: Record<KpiTone, string> = {
  neutral: "bg-muted text-muted-foreground",
  mx: "bg-accent text-accent-foreground",
  success:
    "bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-400",
  info: "bg-sky-50 text-sky-600 dark:bg-sky-500/15 dark:text-sky-400",
  warning:
    "bg-amber-50 text-amber-600 dark:bg-amber-500/15 dark:text-amber-400",
  destructive:
    "bg-red-50 text-red-600 dark:bg-red-500/15 dark:text-red-400",
};

const valueToneClasses: Record<KpiTone, string> = {
  neutral: "text-foreground",
  mx: "text-primary",
  success: "text-emerald-700 dark:text-emerald-400",
  info: "text-sky-700 dark:text-sky-400",
  warning: "text-amber-700 dark:text-amber-400",
  destructive: "text-red-700 dark:text-red-400",
};

export interface KpiCardProps {
  label: string;
  value: React.ReactNode;
  icon?: React.ReactNode;
  iconTone?: KpiTone;
  delta?: React.ReactNode;
  sublabel?: React.ReactNode;
  onClick?: () => void;
  className?: string;
}

export function KpiCard({
  label,
  value,
  icon,
  iconTone = "neutral",
  delta,
  sublabel,
  onClick,
  className,
}: KpiCardProps) {
  const Component = onClick ? "button" : "div";

  return (
    <Component
      type={onClick ? "button" : undefined}
      onClick={onClick}
      data-slot="kpi-card"
      className={cn(
        "w-full text-left rounded-xl border border-border/80 bg-card p-4 shadow-xs transition-all",
        onClick &&
          "cursor-pointer hover:border-border hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/25",
        className
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-muted-foreground truncate">
          {label}
        </span>
        {icon && (
          <div
            className={cn(
              "flex size-8 shrink-0 items-center justify-center rounded-lg [&>svg]:size-4",
              iconToneClasses[iconTone]
            )}
          >
            {icon}
          </div>
        )}
      </div>

      <div className="mt-2 flex flex-wrap items-baseline gap-2">
        <span
          className={cn(
            "text-2xl font-bold tracking-tight tabular-nums",
            valueToneClasses[iconTone]
          )}
        >
          {value}
        </span>
        {delta}
        {sublabel && (
          <span className="text-xs text-muted-foreground">{sublabel}</span>
        )}
      </div>
    </Component>
  );
}
