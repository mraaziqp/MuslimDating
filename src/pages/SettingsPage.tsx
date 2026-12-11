import { useState, type FormEvent, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  BadgeCheck,
  Download,
  FileText,
  KeyRound,
  LogOut,
  MailWarning,
  ShieldBan,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { ConfirmDialog } from "../components/shared/ConfirmDialog";
import { EmptyState, ErrorState, PageHeader, PageLoader } from "../components/shared/PageState";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Label } from "../components/ui/label";
import { useAuth } from "../context/AuthContext";
import { useAsync } from "../hooks/useAsync";
import { api, errorMessage } from "../lib/api";
import { CURRENT_TERMS_VERSION } from "../lib/constants";
import type { SelfUser } from "../lib/contracts";
import { timeAgo } from "../lib/format";

function Section({ icon, title, description, children }: { icon: ReactNode; title: string; description?: ReactNode; children: ReactNode }) {
  return (
    <section className="rounded-3xl border border-cream-200 bg-white p-5 sm:p-6">
      <div className="flex items-start gap-3">
        <div className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-brand-50 text-brand-700 [&_svg]:size-5">
          {icon}
        </div>
        <div className="min-w-0 flex-1 space-y-1">
          <h2 className="font-semibold text-slate-900">{title}</h2>
          {description && <div className="text-sm text-slate-500">{description}</div>}
        </div>
      </div>
      <div className="mt-4 space-y-3">{children}</div>
    </section>
  );
}

export function SettingsPage() {
  const { user } = useAuth();
  if (!user) return <PageLoader />;
  return (
    <div className="mx-auto max-w-2xl space-y-5 px-4 py-6 sm:py-10">
      <PageHeader title="Account & privacy" description="Security, your data and the members you have blocked." />
      <EmailSection user={user} />
      {user.hasPassword && <PasswordSection />}
      <SessionsSection />
      {(user.role === "SOLO" || user.role === "DEPENDENT") && user.onboardingCompleted && <BlockedSection />}
      <TermsSection user={user} />
      <DataSection />
      {user.role !== "ADMIN" && <DeleteSection user={user} />}
    </div>
  );
}

function EmailSection({ user }: { user: SelfUser }) {
  const [busy, setBusy] = useState(false);
  const resend = async () => {
    setBusy(true);
    try {
      const { sent } = await api.resendVerification();
      if (sent) toast.success("We've sent a new confirmation link. It expires in 24 hours.");
      else toast.error("We couldn't send the email right now. Please try again later.");
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Section
      icon={user.emailVerified ? <BadgeCheck /> : <MailWarning />}
      title="Email address"
      description={<span className="break-all">{user.email}</span>}
    >
      {user.emailVerified ? (
        <p className="text-sm font-medium text-brand-700">Confirmed</p>
      ) : (
        <div className="flex flex-col gap-3 rounded-2xl bg-gold-50 p-4 text-sm text-gold-700 sm:flex-row sm:items-center sm:justify-between">
          <span>Not confirmed yet. Confirming it lets us reach you about requests and account security.</span>
          <Button variant="outline" onClick={resend} disabled={busy} className="shrink-0 bg-white">
            {busy ? "Sending…" : "Send a new link"}
          </Button>
        </div>
      )}
    </Section>
  );
}

function PasswordSection() {
  const { replaceSessionToken } = useAuth();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    try {
      const { token } = await api.changePassword({ currentPassword: current, newPassword: next });
      replaceSessionToken(token);
      setCurrent("");
      setNext("");
      toast.success("Password changed. Your other devices have been signed out.");
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Section icon={<KeyRound />} title="Password" description="Changing it signs you out on every other device.">
      <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="current-password">Current password</Label>
          <Input
            id="current-password"
            type="password"
            autoComplete="current-password"
            required
            value={current}
            onChange={(e) => setCurrent(e.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="next-password">New password</Label>
          <Input
            id="next-password"
            type="password"
            autoComplete="new-password"
            minLength={8}
            required
            value={next}
            onChange={(e) => setNext(e.target.value)}
            placeholder="At least 8 characters"
          />
        </div>
        <div className="sm:col-span-2">
          <Button type="submit" disabled={busy} className="bg-brand-700 text-white hover:bg-brand-800">
            {busy ? "Saving…" : "Change password"}
          </Button>
        </div>
      </form>
    </Section>
  );
}

function SessionsSection() {
  const { logout } = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  return (
    <Section
      icon={<LogOut />}
      title="Signed-in devices"
      description="Lost a phone, or signed in on a shared computer? Sign out everywhere, including this device."
    >
      <Button variant="outline" onClick={() => setOpen(true)}>
        Sign out everywhere
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title="Sign out on every device?"
        description="You will need to sign in again here and on any other device."
        confirmLabel="Sign out everywhere"
        onConfirm={async () => {
          try {
            await api.signOutEverywhere();
          } catch (err) {
            toast.error(errorMessage(err));
            throw err;
          }
          await logout();
          navigate("/onboarding", { replace: true });
        }}
      />
    </Section>
  );
}

function BlockedSection() {
  const blocked = useAsync(() => api.blockedMembers(), []);
  const [busyId, setBusyId] = useState<string | null>(null);

  const unblock = async (id: string) => {
    setBusyId(id);
    try {
      await api.setBlocked(id, false);
      toast.success("Unblocked. They may appear in discovery again.");
      void blocked.reload({ silent: true });
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <Section
      icon={<ShieldBan />}
      title="Blocked members"
      description="Blocking is private. Neither of you will see the other in discovery or be able to send a request."
    >
      {blocked.loading && !blocked.data && <p className="text-sm text-slate-500">Loading…</p>}
      {blocked.error && <ErrorState error={blocked.error} onRetry={() => void blocked.reload()} />}
      {blocked.data &&
        (blocked.data.length === 0 ? (
          <EmptyState icon={<ShieldCheck />} title="You haven't blocked anyone" />
        ) : (
          <ul className="divide-y divide-cream-200">
            {blocked.data.map((member) => (
              <li key={member.id} className="flex items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="truncate font-medium text-slate-800">{member.displayName}</p>
                  <p className="text-xs text-slate-500">Blocked {timeAgo(member.blockedAt)}</p>
                </div>
                <Button variant="outline" size="sm" disabled={busyId === member.id} onClick={() => unblock(member.id)}>
                  Unblock
                </Button>
              </li>
            ))}
          </ul>
        ))}
    </Section>
  );
}

function TermsSection({ user }: { user: SelfUser }) {
  const { setUser } = useAuth();
  const [busy, setBusy] = useState(false);
  const current = user.termsVersion === CURRENT_TERMS_VERSION;

  const accept = async () => {
    setBusy(true);
    try {
      setUser(await api.acceptTerms(CURRENT_TERMS_VERSION));
      toast.success("Thank you.");
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Section
      icon={<FileText />}
      title="Terms & privacy"
      description={
        <>
          Read our <Link to="/terms" className="font-medium text-brand-700 hover:underline">Terms of Use</Link> and{" "}
          <Link to="/privacy" className="font-medium text-brand-700 hover:underline">Privacy Notice</Link>.
        </>
      }
    >
      {current ? (
        <p className="text-sm text-slate-600">You have accepted the current version.</p>
      ) : (
        <div className="flex flex-col gap-3 rounded-2xl bg-cream-100 p-4 text-sm sm:flex-row sm:items-center sm:justify-between">
          <span className="text-slate-700">
            {user.termsVersion ? "Our terms have been updated." : "You haven't accepted our terms yet."}
          </span>
          <Button onClick={accept} disabled={busy} className="shrink-0 bg-brand-700 text-white hover:bg-brand-800">
            I have read and accept them
          </Button>
        </div>
      )}
    </Section>
  );
}

function DataSection() {
  const [busy, setBusy] = useState(false);
  const download = async () => {
    setBusy(true);
    try {
      const data = await api.exportData();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "nikahpath-my-data.json";
      link.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Section
      icon={<Download />}
      title="Your data"
      description="Download a copy of the personal information NikahPath holds about you, as a JSON file."
    >
      <Button variant="outline" onClick={download} disabled={busy}>
        {busy ? "Preparing…" : "Download my data"}
      </Button>
    </Section>
  );
}

function DeleteSection({ user }: { user: SelfUser }) {
  const { logout } = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [confirmation, setConfirmation] = useState("");

  const remove = async () => {
    try {
      await api.deleteAccount(user.hasPassword ? { password: confirmation } : { confirmEmail: confirmation });
    } catch (err) {
      toast.error(errorMessage(err));
      throw err;
    }
    await logout();
    toast.success("Your account has been deleted.");
    navigate("/", { replace: true });
  };

  return (
    <Section
      icon={<Trash2 />}
      title="Delete account"
      description="Permanently removes your profile, photo, messages, saved profiles and family links."
    >
      <Button variant="destructive" onClick={() => setOpen(true)}>
        Delete my account
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) setConfirmation("");
        }}
        title="Delete your account?"
        destructive
        confirmLabel="Delete permanently"
        confirmDisabled={confirmation.trim().length === 0}
        description={
          <>
            This cannot be undone. Any open requests and chats will close, and the other members will see that the
            conversation ended. Safety reports and our security log are kept without your personal details, as
            explained in the <Link to="/privacy" className="underline">Privacy Notice</Link>.
          </>
        }
        onConfirm={remove}
      >
        <div className="space-y-1.5">
          <Label htmlFor="delete-confirm">{user.hasPassword ? "Enter your password" : "Type your email address"}</Label>
          <Input
            id="delete-confirm"
            type={user.hasPassword ? "password" : "email"}
            autoComplete={user.hasPassword ? "current-password" : "off"}
            value={confirmation}
            onChange={(e) => setConfirmation(e.target.value)}
            placeholder={user.hasPassword ? "" : user.email}
          />
        </div>
      </ConfirmDialog>
    </Section>
  );
}
