import { useId } from "react";
import type { PublicProfile } from "../../lib/contracts";
import { cn } from "../../lib/utils";
import { ProtectedPhoto } from "../shared/ProtectedPhoto";

/**
 * The header band of a profile card or biodata sheet: a quiet geometric pattern
 * with the member's picture kept small. Photos stay private until mutual consent,
 * so most members show as initials or a blurred thumbnail. The band is the same
 * for everyone, so nobody stands out for their looks or for a louder colour.
 */
export function ProfileVisual({
  profile,
  className,
  size = "md",
}: {
  profile: PublicProfile;
  className?: string;
  size?: "md" | "lg";
}) {
  // useId output is not always a valid URL fragment, so keep only the safe characters.
  const patternId = `pattern-${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  return (
    <div className={cn("relative flex items-center justify-center overflow-hidden bg-brand-900", className)}>
      <svg className="pointer-events-none absolute inset-0 size-full text-gold-300 opacity-[0.16]" aria-hidden>
        <defs>
          <pattern id={patternId} width="48" height="48" patternUnits="userSpaceOnUse">
            <path
              d="M24 2 30 18 46 24 30 30 24 46 18 30 2 24 18 18Z M24 12 32.5 15.5 36 24 32.5 32.5 24 36 15.5 32.5 12 24 15.5 15.5Z"
              fill="none"
              stroke="currentColor"
              strokeWidth="1"
            />
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill={`url(#${patternId})`} />
      </svg>
      <ProtectedPhoto
        userId={profile.id}
        name={profile.displayName}
        access={profile.photoAccess}
        showLock={false}
        className={cn(
          "relative rounded-full bg-brand-700 ring-2 ring-gold-300/50",
          size === "lg" ? "size-24" : "size-16",
        )}
        initialsClassName={cn("font-display text-gold-100", size === "lg" ? "text-3xl" : "text-xl")}
      />
    </div>
  );
}
