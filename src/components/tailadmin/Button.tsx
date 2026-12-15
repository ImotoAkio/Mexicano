import React, { ReactNode } from "react";
import { Button as UiButton } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  children: ReactNode;
  size?: "sm" | "md" | "lg";
  variant?: "primary" | "outline" | "danger" | "success" | "ghost";
  startIcon?: ReactNode;
  endIcon?: ReactNode;
  isLoading?: boolean;
}

const variantMap = {
  primary: "default",
  outline: "outline",
  danger: "destructive",
  success: "success",
  ghost: "ghost",
} as const;

const sizeMap = {
  sm: "sm",
  md: "default",
  lg: "lg",
} as const;

export const Button: React.FC<ButtonProps> = ({
  children,
  size = "md",
  variant = "primary",
  startIcon,
  endIcon,
  className = "",
  disabled = false,
  isLoading = false,
  ...props
}) => {
  return (
    <UiButton
      variant={variantMap[variant]}
      size={sizeMap[size]}
      disabled={disabled}
      isLoading={isLoading}
      className={cn(className)}
      {...props}
    >
      {!isLoading && startIcon && (
        <span className="flex items-center shrink-0">{startIcon}</span>
      )}
      <span>{children}</span>
      {!isLoading && endIcon && (
        <span className="flex items-center shrink-0">{endIcon}</span>
      )}
    </UiButton>
  );
};

export default Button;
