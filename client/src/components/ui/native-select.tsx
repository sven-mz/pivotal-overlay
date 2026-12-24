import * as React from "react"

import { cn } from "@/lib/utils"

/** The browser's own select: keyboard search and touch pickers come for free, also inside OBS docks. */
const NativeSelect = React.forwardRef<HTMLSelectElement, React.ComponentProps<"select">>(
  ({ className, ...props }, ref) => (
    <select
      ref={ref}
      className={cn(
        "h-(--control) w-full min-w-0 rounded-md border border-input bg-field px-2.5 text-base font-normal aria-invalid:border-destructive disabled:cursor-not-allowed disabled:opacity-50 sm:text-[15px] [&_option]:bg-popover",
        className
      )}
      {...props}
    />
  )
)
NativeSelect.displayName = "NativeSelect"

export { NativeSelect }
