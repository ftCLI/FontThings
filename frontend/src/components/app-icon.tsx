import appIcon from "@/assets/app-icon.svg"

/** The FontThings icon (packaging/icon/icon-windows-small.svg): an outline "f" with its nodes and a coral Bézier handle. */
export function AppIcon({ className }: { className?: string }) {
  return <img src={appIcon} className={className} alt="FontThings" title="FontThings" draggable={false} />
}
