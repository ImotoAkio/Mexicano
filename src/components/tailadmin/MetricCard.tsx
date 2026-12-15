import React from "react";
import { cn } from "@/lib/utils";
import Badge, { BadgeColor } from "./Badge";

export interface MetricCardProps {
  title: string;
  value: string | number;
  icon: React.ReactNode;
  iconBgColor?: string;
  badgeText?: string;
  badgeColor?: BadgeColor;
  badgeIcon?: React.ReactNode;
  subtitle?: string;
  className?: string;
  onClick?: () => void;
}

export const MetricCard: React.FC<MetricCardProps> = ({
  title,
  value,
  icon,
  iconBgColor = "bg-accent text-accent-foreground border border-primary/15",
  badgeText,
  badgeColor = "success",
  badgeIcon,
  subtitle,
  className = "",
  onClick,
}) => {
  return (
    <div
      data-slot="metric-card"
      onClick={onClick}
      className={cn(
        "rounded-xl border border-border/80 bg-card p-5 shadow-xs transition-all duration-200 hover:shadow-md",
        onClick && "cursor-pointer hover:border-border",
        className
      )}
    >
      <div className="flex items-center justify-between">
        <div
          className={cn(
            "flex h-11 w-11 items-center justify-center rounded-xl transition-transform duration-200",
            iconBgColor
          )}
        >
          {icon}
        </div>

        {badgeText && (
          <Badge color={badgeColor} size="sm" startIcon={badgeIcon}>
            {badgeText}
          </Badge>
        )}
      </div>

      <div className="mt-4 flex flex-col">
        <span className="text-xs font-medium text-muted-foreground">
          {title}
        </span>
        <h4 className="mt-1 text-2xl font-bold tracking-tight text-foreground tabular-nums">
          {value}
        </h4>
        {subtitle && (
          <span className="mt-1 text-xs font-normal text-muted-foreground">
            {subtitle}
          </span>
        )}
      </div>
    </div>
  );
};

export default MetricCard;
