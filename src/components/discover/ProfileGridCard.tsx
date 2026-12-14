import { BookmarkCheck, BookmarkPlus, Briefcase, CheckCircle2, Clock, MapPin, Send, ShieldCheck, StickyNote, Utensils } from "lucide-react";
import type { Compatibility } from "../../lib/compatibility";
import type { DiscoverProfile } from "../../lib/contracts";
import { cn } from "../../lib/utils";
import { Button } from "../ui/button";
import { ProfileVisual } from "./ProfileVisual";

interface ProfileGridCardProps {
  profile: DiscoverProfile;
  compatibility: Compatibility;
  onOpen: (profile: DiscoverProfile) => void;
  onInterested: (profile: DiscoverProfile) => void;
  /** Hides the profile privately ("Not for me"), or removes it from the shortlist. */
  onPass?: (profile: DiscoverProfile) => void;
  onToggleSave?: (profile: DiscoverProfile) => void;
  /** Label for the hide button; the shortlist calls it "Remove". */
  passLabel?: string;
  requestDisabled: boolean;
  busy: boolean;
}

/** One member's biodata in brief, with the decisions a seeker can take on it. */
export function ProfileGridCard({
  profile,
  compatibility,
  onOpen,
  onInterested,
  onPass,
  onToggleSave,
  passLabel = "Not for me",
  requestDisabled,
  busy,
}: ProfileGridCardProps) {
  const inCommon = compatibility.reasons[0];
  return (
    <article className="flex flex-col overflow-hidden rounded-3xl border border-cream-200 bg-white shadow-xs">
      {/* The band repeats the name button below, so it is skipped by keyboard and screen readers. */}
      <button type="button" tabIndex={-1} aria-hidden onClick={() => onOpen(profile)} className="block h-24 w-full">
        <ProfileVisual profile={profile} className="size-full" />
      </button>

      <div className="flex flex-1 flex-col gap-3 p-4">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h2 className="font-display text-xl leading-tight font-semibold text-brand-950">
              <button
                type="button"
                onClick={() => onOpen(profile)}
                className="text-left underline-offset-4 outline-none hover:underline focus-visible:underline"
                aria-label={`View ${profile.displayName}'s full profile`}
              >
                {profile.displayName}
                {profile.age !== null && <span className="font-normal text-slate-500">, {profile.age}</span>}
              </button>
            </h2>
            {profile.location && (
              <p className="mt-0.5 flex items-center gap-1 text-xs text-slate-500">
                <MapPin className="size-3.5 shrink-0" /> <span className="truncate">{profile.location}</span>
              </p>
            )}
          </div>
          {profile.waliInvolved && (
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-800">
              <ShieldCheck className="size-3.5" /> Wali involved
            </span>
          )}
        </div>

        <ul className="space-y-1.5 text-sm text-slate-600">
          {profile.prayerFrequency && (
            <li className="flex items-center gap-2">
              <Clock className="size-4 shrink-0 text-brand-500" /> Prays {profile.prayerFrequency.toLowerCase()}
            </li>
          )}
          {profile.profession && (
            <li className="flex items-center gap-2">
              <Briefcase className="size-4 shrink-0 text-brand-500" />
              <span className="truncate">{[profile.profession, profile.education].filter(Boolean).join(" · ")}</span>
            </li>
          )}
          {profile.dietaryHabits && (
            <li className="flex items-center gap-2">
              <Utensils className="size-4 shrink-0 text-brand-500" /> {profile.dietaryHabits}
            </li>
          )}
        </ul>
        {profile.bio && <p className="line-clamp-2 text-sm text-slate-500">{profile.bio}</p>}
        {inCommon && (
          <p className="flex items-start gap-1.5 text-xs text-brand-800" title="Based only on the details you have both shared">
            <CheckCircle2 className="mt-px size-3.5 shrink-0 text-brand-500" /> {inCommon}
          </p>
        )}
        {profile.note && (
          <p className="flex items-start gap-1.5 rounded-xl bg-gold-50 px-2.5 py-2 text-xs text-gold-700">
            <StickyNote className="mt-0.5 size-3.5 shrink-0" />
            <span className="line-clamp-2">{profile.note}</span>
          </p>
        )}

        <div className="mt-auto space-y-1.5 border-t border-cream-100 pt-3">
          <Button
            className="h-10 w-full rounded-xl bg-brand-700 font-semibold text-white hover:bg-brand-800"
            disabled={requestDisabled || busy}
            onClick={() => onInterested(profile)}
          >
            <Send /> {busy ? "Sending…" : "Request introduction"}
          </Button>
          {(onPass || onToggleSave) && (
            <div className="flex items-center justify-between gap-2">
              {onPass ? (
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-9 rounded-xl px-2.5 text-slate-500"
                  onClick={() => onPass(profile)}
                  aria-label={`${passLabel}: ${profile.displayName}`}
                >
                  {passLabel}
                </Button>
              ) : (
                <span />
              )}
              {onToggleSave && (
                <Button
                  variant="ghost"
                  size="sm"
                  className={cn("h-9 rounded-xl px-2.5", profile.saved ? "bg-gold-50 text-gold-700" : "text-slate-500")}
                  onClick={() => onToggleSave(profile)}
                  aria-pressed={profile.saved}
                  aria-label={profile.saved ? `Remove ${profile.displayName} from your shortlist` : `Add ${profile.displayName} to your shortlist`}
                >
                  {profile.saved ? <BookmarkCheck /> : <BookmarkPlus />} {profile.saved ? "Shortlisted" : "Shortlist"}
                </Button>
              )}
            </div>
          )}
        </div>
      </div>
    </article>
  );
}
