import appIcon from "@/assets/app-icon.svg"
import stemhistIcon from "@/assets/stemhist-icon.svg"

/** The FontThings icon (packaging/icon/icon-windows-small.svg): an outline "f" with its nodes and a coral Bézier handle. */
export function AppIcon({ className }: { className?: string }) {
  return <img src={appIcon} className={className} alt="FontThings" title="FontThings" draggable={false} />
}

/** The icon of OTF Stemhist: a histogram, with the bar of the width chosen in the coral of FontThings. */
export function StemhistIcon({ className }: { className?: string }) {
  return <img src={stemhistIcon} className={className} alt="OTF Stemhist" title="OTF Stemhist" draggable={false} />
}
