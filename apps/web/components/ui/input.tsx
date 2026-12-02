import { type InputHTMLAttributes, forwardRef } from "react";
import { cn } from "@/lib/utils";

const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(
  ({ className, ...props }, ref) => (
    <input
      ref={ref}
      className={cn(
        "flex-1 border-none bg-transparent text-ink font-body text-[0.9375rem] outline-none placeholder:text-faint",
        className
      )}
      {...props}
    />
  )
);
Input.displayName = "Input";

export { Input };
