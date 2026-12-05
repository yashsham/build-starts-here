/**
 * EDXSO brand mark.
 *
 * The previous logo was loaded from Lovable's asset CDN
 * (`/__l5e/assets-v1/<id>/edxso-logo.png`). That path is only served by the
 * Lovable-hosted deployment, so the logo 404'd whenever the app ran locally.
 *
 * The mark is now rendered inline as SVG using the same design as the project
 * icon (Electric Blue #0066FF pill + white "EDXSO" wordmark). Inline SVG is
 * crisp at any size, inherits the app fonts, and has no runtime dependency on
 * an external asset.
 */

export interface EdxsoLogoProps {
  /** Extra classes for the root <svg> element. */
  className?: string;
  /** Accessible label. */
  title?: string;
}

export function EdxsoLogo({ className, title = "EDXSO" }: EdxsoLogoProps) {
  return (
    <svg
      viewBox="0 0 120 38"
      role="img"
      aria-label={title}
      className={className}
      xmlns="http://www.w3.org/2000/svg"
    >
      <title>{title}</title>
      <rect width="120" height="38" rx="8" fill="#0066FF" />
      <text
        x="60"
        y="19"
        textAnchor="middle"
        dominantBaseline="central"
        fill="#FFFFFF"
        fontFamily="'Plus Jakarta Sans', 'Segoe UI', Arial, sans-serif"
        fontWeight={800}
        fontSize={27}
        textLength={90}
        lengthAdjust="spacingAndGlyphs"
      >
        EDXSO
      </text>
    </svg>
  );
}
