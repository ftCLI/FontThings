import type { ComponentType, ReactNode } from "react"

/** The icon of a tool: one of GitHub's Octicons, or one of those below. */
export type ToolIcon = ComponentType<{ size?: number; className?: string }>

/**
 * The icons of what Octicons doesn't have, as its guidelines draw them (primer.style/octicons/design-guidelines): a grid of 16,
 * lines of 1.5 px (also at 24 px) with round ends, in the color of the text. Only for a topic of the fonts: a command has its Octicon.
 */
function drawn(name: string, drawing: ReactNode): ToolIcon {
  function Icon({ size = 16, className }: { size?: number; className?: string }) {
    return (
      <svg aria-hidden="true" focusable="false" width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={(1.5 * 16) / size} strokeLinecap="round" strokeLinejoin="round" className={className} style={{ display: "inline-block", overflow: "visible", verticalAlign: "text-bottom" }}>
        {drawing}
      </svg>
    )
  }
  Icon.displayName = name
  return Icon
}

const filled = { fill: "currentColor", stroke: "none" }

/** A letter between the two lines of its height. */
export const MetricsIcon = drawn(
  "MetricsIcon",
  <path d="M1.75 1.75h12.5M1.75 14.25h12.5M4.75 11.25 8 4.5l3.25 6.75M5.9 9h4.2" />,
)

/** A curve with its points and its handles. */
export const OutlinesIcon = drawn(
  "OutlinesIcon",
  <>
    <path d="M3 10.25C3 6 5 3.25 8 3.25s5 2.75 5 7M3.75 3.25h8.5M1.75 10.75h2.5v2.5h-2.5zM11.75 10.75h2.5v2.5h-2.5z" />
    <circle cx="2.25" cy="3.25" r="1.5" {...filled} />
    <circle cx="13.75" cy="3.25" r="1.5" {...filled} />
  </>,
)

/** A letter among the boxes of the glyphs. */
export const GlyphSetIcon = drawn(
  "GlyphSetIcon",
  <>
    <path d="M1.5 6.5 4 1.5l2.5 5M2.4 5h3.2" />
    <rect x="9.75" y="1.75" width="4.5" height="4.5" rx=".75" />
    <rect x="1.75" y="9.75" width="4.5" height="4.5" rx=".75" />
    <rect x="9.75" y="9.75" width="4.5" height="4.5" rx=".75" />
  </>,
)

/** The ligature of f and i. */
export const FeaturesIcon = drawn(
  "FeaturesIcon",
  <>
    <path d="M4.75 14.25V5c0-2 1.25-3.25 3.25-3.25h1.25M2 6.75h9.75v7.5" />
    <circle cx="11.75" cy="2.75" r="1.1" {...filled} />
  </>,
)

/** The pixels of a slanted edge. */
export const TtfHintingIcon = drawn(
  "TtfHintingIcon",
  <>
    <rect x="1.75" y="1.75" width="12.5" height="12.5" rx="1" />
    <path d="M4 9h3V7h2V4h3v8H4z" {...filled} />
  </>,
)

/** A stem, measured. */
export const OtfHintingIcon = drawn(
  "OtfHintingIcon",
  <path d="M6 1.75v12.5M10 1.75v12.5M.9 8h2.2M15.1 8h-2.2M1.9 6.4 3.4 8 1.9 9.6M14.1 6.4 12.6 8l1.5 1.6" />,
)

/** A page with a letter. */
export const SpecimenIcon = drawn(
  "SpecimenIcon",
  <>
    <rect x="2.75" y="1" width="10.5" height="14" rx="1" />
    <path d="M5.5 9 8 3.9 10.5 9M6.4 7.4h3.2M5.5 12h5" />
  </>,
)
