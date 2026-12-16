/**
 * The Glyph mark: a lowercase "g" drawn as one continuous stroke, with a small
 * subscript square, the subscript being the reason Glyph exists.
 */
export function LogoMark({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden className="g-logo-mark">
      <rect x="1" y="1" width="30" height="30" rx="8" fill="var(--logo-bg)" />
      <path
        d="M19.5 11.2a5.2 5.2 0 1 0 0 6.6M19.5 9.5v10.2a4.3 4.3 0 0 1-7.9 2.4"
        fill="none"
        stroke="var(--logo-fg)"
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <rect x="22.4" y="20.2" width="4.2" height="4.2" rx="1.1" fill="var(--accent)" />
    </svg>
  );
}

export function Wordmark() {
  return (
    <span className="g-wordmark">
      <LogoMark />
      <span className="g-wordmark-text">Glypha</span>
    </span>
  );
}
