import { type ButtonHTMLAttributes, forwardRef } from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-sm whitespace-nowrap font-body font-semibold cursor-pointer transition-all duration-100 no-underline active:scale-[0.97] disabled:pointer-events-none disabled:opacity-50",
  {
    variants: {
      variant: {
        primary:
          "bg-linear-to-br from-action-from to-action-to text-on-action hover:opacity-90 hover:no-underline",
        secondary:
          "bg-transparent border-[1.5px] border-line-strong text-ink hover:border-accent hover:text-accent hover:no-underline",
        ghost:
          "bg-transparent text-dim hover:text-ink hover:bg-surface-alt hover:no-underline",
      },
      size: {
        default: "h-[54px] px-2xl rounded-[18px] text-base",
        sm: "h-10 px-5 rounded-md text-sm",
        icon: "h-10 w-10 rounded-md",
      },
    },
    defaultVariants: { variant: "primary", size: "default" },
  }
);

export interface ButtonProps
  extends ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : "button";
    return (
      <Comp
        className={cn(buttonVariants({ variant, size, className }))}
        ref={ref}
        {...props}
      />
    );
  }
);
Button.displayName = "Button";

export { Button, buttonVariants };
