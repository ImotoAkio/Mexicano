import React from "react";
import { cn } from "@/lib/utils";

export type BadgeVariant = "light" | "solid";
export type BadgeSize = "sm" | "md";
export type BadgeColor =
  | "primary"
  | "brand"
  | "success"
  | "error"
  | "warning"
  | "info"
  | "light"
  | "dark";

export interface BadgeProps {
  variant?: BadgeVariant;
  size?: BadgeSize;
  color?: BadgeColor;
  startIcon?: React.ReactNode;
  endIcon?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}

export const Badge: React.FC<BadgeProps> = ({
  variant = "light",
  color = "primary",
  size = "md",
  startIcon,
  endIcon,
  children,
  className = "",
}) => {
  const baseStyles =
    "inline-flex items-center justify-center gap-1.5 rounded-full font-semibold transition-colors";

  const sizeStyles = {
    sm: "px-2 py-0.5 text-[10px] leading-tight",
    md: "px-2.5 py-0.5 text-xs leading-normal",
  };

  const variants = {
    light: {
      primary:
        "bg-accent text-accent-foreground border border-primary/20",
      brand:
        "bg-accent text-accent-foreground border border-primary/20",
      success:
        "bg-emerald-50 text-emerald-700 border border-emerald-200/80 dark:bg-emerald-500/15 dark:text-emerald-400 dark:border-emerald-500/35",
      error:
        "bg-red-50 text-red-700 border border-red-200/80 dark:bg-red-500/15 dark:text-red-400 dark:border-red-500/35",
      warning:
        "bg-amber-50 text-amber-800 border border-amber-200/80 dark:bg-amber-500/15 dark:text-amber-400 dark:border-amber-500/35",
      info:
        "bg-sky-50 text-sky-700 border border-sky-200/80 dark:bg-sky-500/15 dark:text-sky-400 dark:border-sky-500/35",
      light:
        "bg-muted text-muted-foreground border border-border",
      dark:
        "bg-primary text-primary-foreground border border-transparent",
    },
    solid: {
      primary: "bg-primary text-primary-foreground shadow-2xs",
      brand: "bg-primary text-primary-foreground shadow-2xs",
      success: "bg-emerald-600 text-white shadow-2xs",
      error: "bg-destructive text-destructive-foreground shadow-2xs",
      warning: "bg-amber-500 text-white shadow-2xs",
      info: "bg-sky-600 text-white shadow-2xs",
      light: "bg-secondary text-secondary-foreground",
      dark: "bg-foreground text-background shadow-2xs",
    },
  };

  const sizeClass = sizeStyles[size];
  const colorStyles = variants[variant][color] || variants[variant].primary;

  return (
    <span
      data-slot="badge"
      className={cn(baseStyles, sizeClass, colorStyles, className)}
    >
      {startIcon && <span className="shrink-0 flex items-center">{startIcon}</span>}
      <span>{children}</span>
      {endIcon && <span className="shrink-0 flex items-center">{endIcon}</span>}
    </span>
  );
};

export default Badge;
