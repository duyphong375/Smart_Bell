import * as React from "react"
import { cva } from "class-variance-authority"

import { cn } from "@/lib/utils"

// Nhãn vuông góc 4px (không dùng pill) để khác nút bấm
const badgeVariants = cva(
  "inline-flex items-center gap-1.5 whitespace-nowrap rounded-sm border px-1.5 py-0.5 text-xs font-medium leading-4",
  {
    variants: {
      variant: {
        default: "border-transparent bg-primary text-primary-foreground",
        secondary: "border-transparent bg-secondary text-secondary-foreground",
        outline: "text-foreground",
        muted: "border-transparent bg-muted text-muted-foreground",
        safe: "border-transparent bg-safe/[0.12] text-safe dark:bg-safe/[0.18]",
        caution: "border-transparent bg-caution text-caution-foreground",
        alarm: "border-transparent bg-alarm text-alarm-foreground",
        offline: "border-transparent bg-muted text-muted-foreground",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
)

function Badge({ className, variant, ...props }) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />
}

export { Badge, badgeVariants }
