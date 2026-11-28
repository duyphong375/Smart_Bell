import { Toaster as Sonner } from "sonner"
import { useTheme } from "@/context/ThemeContext"

const Toaster = (props) => {
  const { resolved } = useTheme()

  return (
    <Sonner
      theme={resolved}
      position="bottom-right"
      className="toaster group"
      toastOptions={{
        classNames: {
          toast:
            "group toast group-[.toaster]:rounded-md group-[.toaster]:border-border group-[.toaster]:bg-popover group-[.toaster]:font-sans group-[.toaster]:text-popover-foreground group-[.toaster]:shadow-float",
          description: "group-[.toast]:text-muted-foreground",
          actionButton: "group-[.toast]:bg-primary group-[.toast]:text-primary-foreground",
          cancelButton: "group-[.toast]:bg-muted group-[.toast]:text-muted-foreground",
          success: "[&_[data-icon]]:text-safe",
          error: "[&_[data-icon]]:text-alarm",
        },
      }}
      {...props}
    />
  )
}

export { Toaster }
