import appIcon from "@/assets/app-icon.svg"
import stemhistIcon from "@/assets/stemhist-icon.svg"
import variableIcon from "@/assets/variable-icon.svg"

/** The FontThings icon (packaging/icon/icon-windows-small.svg): an outline "f" with its nodes and a coral Bézier handle. */
export function AppIcon({ className }: { className?: string }) {
  return <img src={appIcon} className={className} alt="FontThings" title="FontThings" draggable={false} />
}

/** The icon of OTF hinting: a stem, measured, as in the sidebar (`OtfHintingIcon`), with its arrows in the coral of FontThings. */
export function StemhistIcon({ className }: { className?: string }) {
  return <img src={stemhistIcon} className={className} alt="OTF hinting" title="OTF hinting" draggable={false} />
}

/** The icon of Variable fonts: two axes, with the place on one in the coral of FontThings. */
export function VariableIcon({ className }: { className?: string }) {
  return <img src={variableIcon} className={className} alt="Variable fonts" title="Variable fonts" draggable={false} />
}
