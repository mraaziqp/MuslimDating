import { cn } from "../../lib/utils";

/** NikahPath's mark: an eight-pointed star, the same figure as the app icon. */
export function BrandMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 512 512" className={cn("shrink-0", className)} aria-hidden>
      <g fill="currentColor">
        <rect x="138" y="138" width="236" height="236" />
        <rect x="138" y="138" width="236" height="236" transform="rotate(45 256 256)" />
      </g>
      <circle cx="256" cy="256" r="74" fill="white" />
      <circle cx="256" cy="256" r="44" fill="currentColor" />
    </svg>
  );
}
