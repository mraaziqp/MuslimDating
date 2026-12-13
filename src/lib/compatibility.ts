/**
 * A plain-language "what you have in common" summary for the discovery cards.
 *
 * Only details both members have chosen to share are compared. There is
 * deliberately no score or percentage: a number implies a prediction this app
 * cannot make. Instead it lists what the two members share and, gently, where
 * their answers differ enough to be worth a conversation. It is a guide for
 * talking, not a verdict, and it never infers anything that was not shared.
 */
import { DIETARY_HABITS, PRAYER_FREQUENCIES } from "./constants";
import type { PublicProfile, SelfUser } from "./contracts";

export interface Compatibility {
  /** Things both members share, most significant first. */
  reasons: string[];
  /** Neutral notes where both shared an answer and the answers differ noticeably. */
  toDiscuss: string[];
}

type Comparable = Pick<
  SelfUser | PublicProfile,
  "prayerFrequency" | "dietaryHabits" | "location" | "age" | "languages" | "education"
> & {
  /** The viewer's own hidden fields: a detail they keep private is not compared either. */
  hiddenFields?: readonly string[];
};

/** Treats fields the member has hidden as unshared. (Other members' hidden fields already arrive as null.) */
function shared(person: Comparable): Comparable {
  const hidden = new Set(person.hiddenFields ?? []);
  if (hidden.size === 0) return person;
  return {
    prayerFrequency: hidden.has("prayerFrequency") ? null : person.prayerFrequency,
    dietaryHabits: hidden.has("dietaryHabits") ? null : person.dietaryHabits,
    location: hidden.has("location") ? null : person.location,
    age: hidden.has("age") ? null : person.age,
    languages: hidden.has("languages") ? [] : person.languages,
    education: hidden.has("education") ? null : person.education,
  };
}

const EMPTY: Compatibility = { reasons: [], toDiscuss: [] };

/** Distance between two answers on an ordered scale, or null if either is missing or unknown. */
function distance(options: readonly string[], a: string | null, b: string | null): number | null {
  if (!a || !b) return null;
  const ia = options.indexOf(a);
  const ib = options.indexOf(b);
  if (ia < 0 || ib < 0) return null;
  return Math.abs(ia - ib);
}

function placeParts(location: string | null): { city: string; country: string } | null {
  const parts = (location ?? "")
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  const city = parts[0];
  if (!city) return null;
  return { city, country: parts.length > 1 ? (parts[parts.length - 1] ?? "") : "" };
}

const same = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: "base" }) === 0;

export function compatibility(viewerInput: Comparable | null, profileInput: Comparable): Compatibility {
  if (!viewerInput) return EMPTY;
  const viewer = shared(viewerInput);
  const profile = shared(profileInput);
  const reasons: string[] = [];
  const toDiscuss: string[] = [];

  const prayer = distance(PRAYER_FREQUENCIES, viewer.prayerFrequency, profile.prayerFrequency);
  if (prayer === 0) reasons.push(`You both pray ${profile.prayerFrequency?.toLowerCase()}`);
  else if (prayer !== null && prayer >= 2) toDiscuss.push("Your prayer routines differ, which is worth talking about");

  const diet = distance(DIETARY_HABITS, viewer.dietaryHabits, profile.dietaryHabits);
  if (diet === 0) reasons.push(`You both keep ${profile.dietaryHabits?.toLowerCase()}`);
  else if (diet !== null && diet >= 2) toDiscuss.push("Your dietary practices differ");

  const here = placeParts(viewer.location);
  const there = placeParts(profile.location);
  if (here && there) {
    if (same(here.city, there.city)) reasons.push(`You are both in ${there.city}`);
    else if (here.country && there.country && same(here.country, there.country)) {
      reasons.push(`You are both in ${there.country}`);
    } else if (here.country && there.country) {
      toDiscuss.push("You live in different countries, so talk about where you would settle");
    }
  }

  if (viewer.age !== null && profile.age !== null) {
    const gap = Math.abs(viewer.age - profile.age);
    if (gap <= 3) reasons.push("You are close in age");
    else if (gap > 10) toDiscuss.push(`There are ${gap} years between you`);
  }

  if (viewer.languages.length > 0 && profile.languages.length > 0) {
    const shared = profile.languages.filter((language) => viewer.languages.some((mine) => same(mine, language)));
    if (shared.length > 0) reasons.push(`You both speak ${shared.slice(0, 2).join(" and ")}`);
    else toDiscuss.push("You don't list a language in common");
  }

  if (viewer.education && profile.education && viewer.education === profile.education && viewer.education !== "Other") {
    reasons.push(`You both studied to ${profile.education} level`);
  }

  return { reasons, toDiscuss };
}
