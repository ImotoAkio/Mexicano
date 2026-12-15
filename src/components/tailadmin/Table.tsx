import React, { ReactNode } from "react";
import { cn } from "@/lib/utils";

interface TableProps {
  children: ReactNode;
  className?: string;
  wrapperClassName?: string;
}

export const Table: React.FC<TableProps> = ({
  children,
  className = "",
  wrapperClassName = "",
}) => {
  return (
    <div
      data-slot="table-container"
      className={cn("overflow-x-auto light-scrollbar w-full", wrapperClassName)}
    >
      <table
        data-slot="table"
        className={cn("min-w-full divide-y divide-border text-left text-sm", className)}
      >
        {children}
      </table>
    </div>
  );
};

export const TableHeader: React.FC<{ children: ReactNode; className?: string }> = ({
  children,
  className = "",
}) => {
  return (
    <thead
      data-slot="table-header"
      className={cn(
        "bg-muted/60 text-[11px] font-semibold text-muted-foreground uppercase tracking-wider border-b border-border",
        className
      )}
    >
      {children}
    </thead>
  );
};

export const TableBody: React.FC<{ children: ReactNode; className?: string }> = ({
  children,
  className = "",
}) => {
  return (
    <tbody
      data-slot="table-body"
      className={cn("divide-y divide-border/70 bg-card", className)}
    >
      {children}
    </tbody>
  );
};

export const TableRow: React.FC<{
  children: ReactNode;
  className?: string;
  onClick?: () => void;
}> = ({ children, className = "", onClick }) => {
  return (
    <tr
      data-slot="table-row"
      onClick={onClick}
      className={cn(
        "transition-colors duration-150 hover:bg-muted/40",
        onClick && "cursor-pointer",
        className
      )}
    >
      {children}
    </tr>
  );
};

export const TableCell: React.FC<{
  children: ReactNode;
  isHeader?: boolean;
  className?: string;
  colSpan?: number;
}> = ({ children, isHeader = false, className = "", colSpan }) => {
  const Tag = isHeader ? "th" : "td";
  return (
    <Tag
      data-slot={isHeader ? "table-head" : "table-cell"}
      colSpan={colSpan}
      className={cn(
        isHeader
          ? "px-4 py-3 text-[11px] font-semibold text-muted-foreground whitespace-nowrap"
          : "px-4 py-3 text-[13px] text-foreground align-middle",
        className
      )}
    >
      {children}
    </Tag>
  );
};

export default Table;
