import React from "react";
import { PageHeader as UiPageHeader } from "@/components/ui/page-header";

export interface PageHeaderProps {
  pageTitle: string;
  subtitle?: string;
  breadcrumbs?: { label: string; href?: string; onClick?: () => void }[];
  actions?: React.ReactNode;
  className?: string;
}

export const PageHeader: React.FC<PageHeaderProps> = ({
  pageTitle,
  subtitle,
  breadcrumbs = [{ label: "Financeiro" }, { label: pageTitle }],
  actions,
  className = "",
}) => {
  return (
    <UiPageHeader
      title={pageTitle}
      subtitle={subtitle}
      breadcrumbs={breadcrumbs?.map((b) => ({ label: b.label, onClick: b.onClick }))}
      actions={actions}
      className={className ? `mb-4 sm:mb-6 ${className}` : "mb-4 sm:mb-6"}
    />
  );
};

export default PageHeader;
