import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { Flag, LifeBuoy, MessageSquareText, Phone, ShieldBan, ShieldCheck, Siren } from "lucide-react";
import { toast } from "sonner";
import { EmptyState, ErrorState, PageHeader, PageLoader } from "../components/shared/PageState";
import { Section } from "../components/shared/Section";
import { Button, buttonVariants } from "../components/ui/button";
import { Label } from "../components/ui/label";
import { NativeSelect } from "../components/ui/native-select";
import { Textarea } from "../components/ui/textarea";
import { readAppealToken, useAuth } from "../context/AuthContext";
import { useAsync } from "../hooks/useAsync";
import { api, errorMessage } from "../lib/api";
import {
  APPEAL_SUBJECTS,
  HELP_SUBJECTS,
  REPORT_CATEGORY_INFO,
  SAFETY_CASE_SUBJECT_LABELS,
  type SafetyCaseSubject,
} from "../lib/constants";
import type { SafetyCaseView } from "../lib/contracts";
import { timeAgo } from "../lib/format";
import { cn } from "../lib/utils";

const SAFETY_TIPS = [
  "Keep conversations on NikahPath until you have met in person with family present. Moving to another app early removes the protections here.",
  "Never send money, gift cards, crypto or bank details to someone you have met online, whatever the reason given.",
  "Do not share your home address, workplace, ID number or financial information in chat.",
  "Meet for the first time in a public place, with your wali or a mahram, and tell someone you trust where you will be.",
  "Trust your instincts. If someone pressures you, rushes you or asks you to keep things secret, report them and step back.",
];

export function SafetyPage() {
  const { user } = useAuth();
  const overview = useAsync(() => api.safetyOverview(), []);
  if (!user) return <PageLoader />;

  return (
    <div className="mx-auto max-w-2xl space-y-5 px-4 py-6 sm:py-10">
      <PageHeader title="Safety Centre" description="Get help, follow up on reports and appeal a moderation decision." />

      <section role="note" className="rounded-3xl border border-red-200 bg-red-50 p-5 text-red-900 sm:p-6">
        <div className="flex items-start gap-3">
          <Siren className="mt-0.5 size-5 shrink-0" aria-hidden />
          <div className="space-y-2 text-sm">
            <p className="font-semibold">If you are in danger right now, contact emergency services first.</p>
            <p>
              In South Africa call SAPS on{" "}
              <a href="tel:10111" className="font-semibold underline">
                10111
              </a>
              , or{" "}
              <a href="tel:112" className="font-semibold underline">
                112
              </a>{" "}
              from any mobile phone. NikahPath moderators cannot send help to you.
            </p>
          </div>
        </div>
      </section>

      <Section icon={<ShieldCheck />} title="Staying safe">
        <ul className="space-y-2 text-sm text-slate-700">
          {SAFETY_TIPS.map((tip) => (
            <li key={tip} className="flex gap-2">
              <span aria-hidden className="mt-2 size-1.5 shrink-0 rounded-full bg-brand-600" />
              <span>{tip}</span>
            </li>
          ))}
        </ul>
        <p className="text-sm text-slate-500">
          To report someone, open their profile or your chat with them and choose <strong>Report</strong>. To report a
          single message, tap the small flag beside it in the chat.
        </p>
      </Section>

      {overview.error && <ErrorState error={overview.error} onRetry={() => void overview.reload()} />}
      {overview.loading && !overview.data && <PageLoader />}
      {overview.data && (
        <>
          <Section
            icon={<Flag />}
            title="Your reports"
            description="Reports are confidential. To protect everyone's privacy we show the status, not what action was taken."
          >
            {overview.data.reports.length === 0 ? (
              <EmptyState icon={<Flag />} title="You haven't reported anyone" />
            ) : (
              <ul className="divide-y divide-cream-200">
                {overview.data.reports.map((report) => (
                  <li key={report.id} className="flex items-center justify-between gap-3 py-3">
                    <div className="min-w-0">
                      <p className="truncate font-medium text-slate-800">{report.reportedName}</p>
                      <p className="text-xs text-slate-500">
                        {REPORT_CATEGORY_INFO[report.category].label} · {timeAgo(report.createdAt)}
                      </p>
                    </div>
                    <StatusPill status={report.status === "PENDING" ? "Waiting for review" : report.status === "REVIEWED" ? "Being reviewed" : "Closed"} done={report.status === "RESOLVED"} />
                  </li>
                ))}
              </ul>
            )}
            <p className="flex items-center gap-2 text-sm text-slate-500">
              <ShieldBan className="size-4" aria-hidden />
              {overview.data.blockedCount === 0
                ? "You haven't blocked anyone."
                : `You have blocked ${overview.data.blockedCount} member${overview.data.blockedCount === 1 ? "" : "s"}.`}{" "}
              <Link to="/settings" className="font-medium text-brand-700 hover:underline">
                Manage
              </Link>
            </p>
          </Section>

          <CaseForm onCreated={() => void overview.reload({ silent: true })} />

          <Section icon={<MessageSquareText />} title="Your requests and appeals">
            {overview.data.cases.length === 0 ? (
              <EmptyState icon={<MessageSquareText />} title="Nothing here yet" />
            ) : (
              <CaseList cases={overview.data.cases} />
            )}
          </Section>
        </>
      )}
    </div>
  );
}

function StatusPill({ status, done }: { status: string; done: boolean }) {
  return (
    <span
      className={cn(
        "shrink-0 rounded-full px-2.5 py-1 text-xs font-medium",
        done ? "bg-slate-100 text-slate-600" : "bg-gold-50 text-gold-700",
      )}
    >
      {status}
    </span>
  );
}

const OUTCOME_LABELS = { UPHELD: "Decision upheld", OVERTURNED: "Decision overturned", ANSWERED: "Answered" } as const;

export function CaseList({ cases }: { cases: SafetyCaseView[] }) {
  return (
    <ul className="space-y-3">
      {cases.map((c) => (
        <li key={c.id} className="rounded-2xl border border-cream-200 p-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="font-medium text-slate-800">{SAFETY_CASE_SUBJECT_LABELS[c.subject]}</p>
              <p className="text-xs text-slate-500">
                {c.kind === "APPEAL" ? "Appeal" : "Help request"} · {timeAgo(c.createdAt)}
              </p>
            </div>
            <StatusPill status={c.outcome ? OUTCOME_LABELS[c.outcome] : "Open"} done={c.status === "RESOLVED"} />
          </div>
          <p className="mt-2 text-sm whitespace-pre-line text-slate-600">{c.message}</p>
          {c.response && (
            <div className="mt-3 rounded-xl bg-brand-50 p-3 text-sm text-brand-900">
              <p className="mb-1 text-xs font-semibold tracking-wide text-brand-700 uppercase">Our reply</p>
              <p className="whitespace-pre-line">{c.response}</p>
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}

function CaseForm({ onCreated }: { onCreated: () => void }) {
  const [kind, setKind] = useState<"HELP" | "APPEAL">("HELP");
  const [subject, setSubject] = useState<SafetyCaseSubject>("SAFETY_CONCERN");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const subjects: readonly SafetyCaseSubject[] = kind === "APPEAL" ? APPEAL_SUBJECTS : HELP_SUBJECTS;

  const changeKind = (next: "HELP" | "APPEAL") => {
    setKind(next);
    setSubject(next === "APPEAL" ? "PHOTO_REMOVED" : "SAFETY_CONCERN");
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api.openSafetyCase({ kind, subject, message: message.trim() });
      toast.success(kind === "APPEAL" ? "Appeal sent. A moderator will review it." : "Sent. Our team will reply here.");
      setMessage("");
      onCreated();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Section
      id="contact"
      icon={<LifeBuoy />}
      title="Contact the safety team"
      description="Ask for help, raise a concern, or appeal a decision about your account or photo. Replies appear below."
    >
      <form onSubmit={submit} className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="case-kind">This is</Label>
            <NativeSelect id="case-kind" value={kind} onChange={(e) => changeKind(e.target.value === "APPEAL" ? "APPEAL" : "HELP")}>
              <option value="HELP">A question or concern</option>
              <option value="APPEAL">An appeal against a decision</option>
            </NativeSelect>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="case-subject">About</Label>
            <NativeSelect
              id="case-subject"
              value={subject}
              onChange={(e) => {
                const next = subjects.find((s) => s === e.target.value);
                if (next) setSubject(next);
              }}
            >
              {subjects.map((s) => (
                <option key={s} value={s}>
                  {SAFETY_CASE_SUBJECT_LABELS[s]}
                </option>
              ))}
            </NativeSelect>
          </div>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="case-message">Message</Label>
          <Textarea
            id="case-message"
            rows={4}
            maxLength={2000}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="Tell us what happened (at least 10 characters)…"
          />
        </div>
        <div className="flex items-center justify-between gap-3">
          <p className="flex items-center gap-1.5 text-xs text-slate-500">
            <Phone className="size-3.5" aria-hidden /> In an emergency, call 10111 or 112 instead.
          </p>
          <Button type="submit" disabled={busy || message.trim().length < 10}>
            {busy ? "Sending…" : "Send"}
          </Button>
        </div>
      </form>
    </Section>
  );
}

/**
 * For suspended or banned members, who cannot sign in. Works with the token kept when
 * their sign-in was refused (see AuthContext), for this browser tab only.
 */
export function AppealPage() {
  const [token] = useState(() => readAppealToken());
  const status = useAsync(() => (token ? api.restrictedStatus(token) : Promise.resolve(null)), [token]);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setBusy(true);
    try {
      await api.restrictedAppeal(token, message.trim());
      toast.success("Appeal sent. A moderator will review it and reply on this page.");
      setMessage("");
      void status.reload({ silent: true });
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const data = status.data;
  const hasOpenAppeal = data?.appeals.some((a) => a.status === "OPEN") ?? false;

  return (
    <div className="mx-auto max-w-xl space-y-5 px-4 py-6 sm:py-10">
      <PageHeader title="Appeal a decision" description="If you think we got it wrong, tell us. A moderator will review your appeal and reply here." />
      {!token ? (
        <Section icon={<LifeBuoy />} title="Sign in to appeal">
          <p className="text-sm text-slate-600">
            For your security, appeals start from the sign-in page. Sign in as usual; if your account is restricted
            you will see a link back here.
          </p>
          <Link to="/onboarding" className={buttonVariants()}>
            Go to sign in
          </Link>
        </Section>
      ) : status.error ? (
        <ErrorState error={status.error} onRetry={() => void status.reload()} />
      ) : !data ? (
        <PageLoader />
      ) : (
        <>
          <Section icon={<ShieldBan />} title={data.accountStatus === "BANNED" ? "Your account is banned" : "Your account is suspended"}>
            <p className="text-sm text-slate-600">
              {data.accountStatus === "SUSPENDED" && data.suspendedUntil
                ? `It will be restored automatically on ${new Date(data.suspendedUntil).toLocaleDateString()}. `
                : ""}
              While restricted you cannot be seen by other members or message anyone.
            </p>
          </Section>
          {hasOpenAppeal ? (
            <p className="rounded-2xl bg-gold-50 p-4 text-sm text-gold-700">
              Your appeal is with our team. We will reply here; check back by signing in again.
            </p>
          ) : (
            <Section icon={<MessageSquareText />} title="Your appeal">
              <form onSubmit={submit} className="space-y-3">
                <Label htmlFor="appeal-message">Why should we look at this again?</Label>
                <Textarea
                  id="appeal-message"
                  rows={5}
                  maxLength={2000}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder="Explain what happened (at least 10 characters)…"
                />
                <Button type="submit" disabled={busy || message.trim().length < 10}>
                  {busy ? "Sending…" : "Send appeal"}
                </Button>
              </form>
            </Section>
          )}
          {data.appeals.length > 0 && <CaseList cases={data.appeals} />}
        </>
      )}
    </div>
  );
}
