/** The FontThings icon: a dark tile with "F" and a "t" on a blue page. Drawn inline, so it uses the page's Mona Sans. */
export function AppIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={className} role="img" aria-label="FontThings">
      <defs>
        <linearGradient id="ft-icon-bg" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#3a434f" />
          <stop offset="1" stopColor="#1c2026" />
        </linearGradient>
      </defs>
      <rect x="2" y="2" width="60" height="60" rx="13" fill="url(#ft-icon-bg)" />
      <rect x="34" y="20" width="20" height="26" rx="2" fill="#0969da" />
      <text x="10" y="45" fontFamily="Mona Sans" fontWeight="800" fontSize="30" fill="#fff">
        F
      </text>
      <text x="38" y="42" fontFamily="Mona Sans" fontWeight="700" fontSize="22" fill="#fff">
        t
      </text>
    </svg>
  )
}
