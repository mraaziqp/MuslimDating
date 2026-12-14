import { useState } from "react";
import { Link } from "react-router-dom";
import { CheckCircle2, Circle, ShieldCheck } from "lucide-react";
import { useAsync } from "../../hooks/useAsync";
import { api } from "../../lib/api";
import type { FamilyOverview, SelfUser } from "../../lib/contracts";
import { cn } from "../../lib/utils";
import { buttonVariants } from "../ui/button";

const LATER_KEY = "nikahpath_guardian_prompt_later";

interface Step {
  title: string;
  detail: string;
  done: boolean;
  /** Where to act on the step, when it is not done. */
  action?: { to: string; label: string };
}

/** The guardian set-up steps for a seeker, from what is linked and switched on today. */
export function guardianSteps(user: SelfUser, family: FamilyOverview): Step[] {
  const hasWali = family.guardians.some((g) => g.kind === "WALI");
  const hasMahram = family.guardians.some((g) => g.kind === "MAHRAM");
  const vetted = user.role === "DEPENDENT" || user.requiresParentalVetting;
  return [
    {
      title: "Link your wali",
      detail: "Your wali is part of every introduction: they see requests, guide you and can approve before anything opens.",
      done: hasWali,
      action: { to: "/family", label: "Invite your wali" },
    },
    {
      title: "Link a mahram to chaperone",
      detail: hasMahram
        ? "Your mahram joins the family lounge of each conversation."
        : hasWali
          ? "Your wali can chaperone, or add a brother, uncle or other mahram to join the family lounge."
          : "A mahram joins the family lounge of each conversation. No conversation can open without one.",
      done: hasMahram || hasWali,
      action: { to: "/family", label: "Invite a mahram" },
    },
    {
      title: "Let your wali review requests",
      detail: vetted
        ? "Your wali approves each introduction before a conversation opens."
        : "Switch on wali review so every request reaches your wali before a conversation can open.",
      done: vetted,
      action: { to: "/profile", label: "Turn on wali review" },
    },
  ];
}

/** The steps as a checklist, for the Family page. */
export function GuardianChecklist({ user, family }: { user: SelfUser; family: FamilyOverview }) {
  const steps = guardianSteps(user, family);
  return (
    <ol className="space-y-3">
      {steps.map((step) => (
        <li key={step.title} className="flex items-start gap-3">
          {step.done ? (
            <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-emerald-600" aria-label="Done" />
          ) : (
            <Circle className="mt-0.5 size-5 shrink-0 text-slate-300" aria-label="Not done yet" />
          )}
          <div className="min-w-0 flex-1">
            <p className={cn("text-sm font-semibold", step.done ? "text-slate-700" : "text-slate-900")}>{step.title}</p>
            <p className="text-sm text-slate-600">{step.detail}</p>
            {!step.done && step.action && step.action.to !== "/family" && (
              <Link to={step.action.to} className="mt-1 inline-block text-sm font-semibold text-brand-700 underline underline-offset-2">
                {step.action.label}
              </Link>
            )}
          </div>
        </li>
      ))}
    </ol>
  );
}

function laterThisVisit(): boolean {
  try {
    return sessionStorage.getItem(LATER_KEY) === "1";
  } catch {
    return false;
  }
}

/**
 * A prompt for sisters who have not yet set up their guardians. Involving a wali is
 * the member's choice, so the prompt can be put off for the visit, but it returns
 * until the first two steps are done.
 */
export function GuardianPrompt({ user, className }: { user: SelfUser; className?: string }) {
  const isSister = user.gender === "female" && (user.role === "SOLO" || user.role === "DEPENDENT");
  const family = useAsync(() => (isSister ? api.family() : Promise.resolve(null)), [isSister]);
  const [later, setLater] = useState(laterThisVisit);

  if (!isSister || later || !family.data) return null;
  const steps = guardianSteps(user, family.data);
  const remaining = steps.filter((s) => !s.done);
  // Wali review is a recommendation; the prompt itself is about having guardians at all.
  if (steps[0]?.done && steps[1]?.done) return null;
  const next = remaining[0];

  const putOff = () => {
    setLater(true);
    try {
      sessionStorage.setItem(LATER_KEY, "1");
    } catch {
      // Storage unavailable: the prompt is hidden until the page reloads.
    }
  };

  return (
    <section
      aria-label="Set up your wali and mahram"
      className={cn("rounded-2xl border border-gold-200 bg-gold-50 p-4 text-gold-900 sm:p-5", className)}
    >
      <div className="flex items-start gap-3">
        <ShieldCheck className="mt-0.5 size-5 shrink-0 text-gold-700" />
        <div className="min-w-0 flex-1 space-y-2">
          <h2 className="font-semibold">Set up your wali and mahram</h2>
          <p className="text-sm">
            Involving your family protects you and keeps every introduction honourable. Link your wali so they can guide and
            approve, and a mahram to be present in your conversations.
          </p>
          <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
            {steps.map((step) => (
              <li key={step.title} className="flex items-center gap-1">
                {step.done ? <CheckCircle2 className="size-3.5 text-emerald-600" /> : <Circle className="size-3.5 text-gold-500" />}
                {step.title}
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-2 pt-1">
            {next?.action && (
              <Link to={next.action.to} className={cn(buttonVariants({ size: "sm" }), "bg-brand-700 text-white hover:bg-brand-800")}>
                {next.action.label}
              </Link>
            )}
            <button type="button" onClick={putOff} className="h-8 px-2 text-sm text-gold-800 underline-offset-2 hover:underline">
              Remind me later
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
