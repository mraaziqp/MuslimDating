import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { CheckCircle2, KeyRound, Loader2, MailCheck, XCircle } from "lucide-react";
import { toast } from "sonner";
import { Button, buttonVariants } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Label } from "../components/ui/label";
import { useAuth } from "../context/AuthContext";
import { api, errorMessage } from "../lib/api";
import { cn } from "../lib/utils";

/** Narrow centred card used by every sign-in related screen. */
export function AuthShell({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <div className="flex min-h-[calc(100vh-4rem)] items-start justify-center px-4 py-10 sm:items-center">
      <div className="w-full max-w-md rounded-3xl border border-cream-200 bg-white p-6 shadow-[0_20px_60px_-30px_rgba(16,58,41,0.35)] sm:p-8">
        <div className="mb-5 flex size-12 items-center justify-center rounded-2xl bg-brand-50 text-brand-700 [&_svg]:size-6">
          {icon}
        </div>
        <h1 className="font-display text-2xl font-semibold text-brand-900">{title}</h1>
        <div className="mt-3 space-y-4 text-sm text-slate-600">{children}</div>
      </div>
    </div>
  );
}

const primaryButton = "h-11 w-full bg-brand-700 font-semibold text-white hover:bg-brand-800";

// ─── /verify-email?token=… ────────────────────────────────────────────────────

export function VerifyEmailPage() {
  const [params] = useSearchParams();
  const token = params.get("token") ?? "";
  const { user, refresh } = useAuth();
  const [state, setState] = useState<"working" | "done" | "failed">(token ? "working" : "failed");
  const [message, setMessage] = useState("This link is missing its code.");
  const started = useRef(false);

  useEffect(() => {
    // Tokens are single-use: never submit twice (React StrictMode runs effects twice in development).
    if (!token || started.current) return;
    started.current = true;
    api
      .verifyEmail(token)
      .then(async () => {
        setState("done");
        if (user) await refresh();
      })
      .catch((err) => {
        setMessage(errorMessage(err));
        setState("failed");
      });
  }, [token, user, refresh]);

  if (state === "working") {
    return (
      <AuthShell icon={<Loader2 className="animate-spin" />} title="Confirming your email…">
        <p>One moment.</p>
      </AuthShell>
    );
  }
  if (state === "done") {
    return (
      <AuthShell icon={<CheckCircle2 />} title="Email confirmed">
        <p>Thank you. Your email address is confirmed.</p>
        <Link to={user ? "/settings" : "/onboarding"} className={cn(buttonVariants(), primaryButton)}>
          Continue
        </Link>
      </AuthShell>
    );
  }
  return (
    <AuthShell icon={<XCircle />} title="We couldn't confirm your email">
      <p>{message}</p>
      <p>Sign in and use “Send a new link” under Account settings to get a fresh one.</p>
      <Link to={user ? "/settings" : "/onboarding"} className={cn(buttonVariants({ variant: "outline" }), "h-11 w-full")}>
        {user ? "Go to account settings" : "Sign in"}
      </Link>
    </AuthShell>
  );
}

// ─── /forgot-password ─────────────────────────────────────────────────────────

export function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    try {
      await api.forgotPassword(email.trim());
      setSentTo(email.trim());
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  if (sentTo) {
    return (
      <AuthShell icon={<MailCheck />} title="Check your email">
        <p>
          If an account exists for <span className="font-medium text-slate-800">{sentTo}</span>, we have sent a link to
          reset your password. It expires in one hour.
        </p>
        <p>Nothing arrived? Check your spam folder, or try again in a few minutes.</p>
        <Link to="/onboarding" className={cn(buttonVariants({ variant: "outline" }), "h-11 w-full")}>
          Back to sign in
        </Link>
      </AuthShell>
    );
  }

  return (
    <AuthShell icon={<KeyRound />} title="Forgot your password?">
      <p>Enter the email address you registered with and we'll send you a link to choose a new password.</p>
      <form onSubmit={submit} className="space-y-3">
        <div className="space-y-1.5">
          <Label htmlFor="forgot-email">Email</Label>
          <Input
            id="forgot-email"
            type="email"
            autoComplete="email"
            autoCapitalize="none"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
          />
        </div>
        <Button type="submit" disabled={busy} className={primaryButton}>
          {busy ? "Sending…" : "Send reset link"}
        </Button>
      </form>
      <Link to="/onboarding" className="block text-center font-medium text-brand-700 hover:underline">
        Back to sign in
      </Link>
    </AuthShell>
  );
}

// ─── /reset-password?token=… ──────────────────────────────────────────────────

export function ResetPasswordPage() {
  const [params] = useSearchParams();
  const token = params.get("token") ?? "";
  const { logout } = useAuth();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (password !== confirm) {
      toast.error("The two passwords don't match.");
      return;
    }
    setBusy(true);
    try {
      await api.resetPassword({ token, password });
      // Every earlier session was revoked by the reset, including any on this device.
      await logout();
      setDone(true);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  if (!token) {
    return (
      <AuthShell icon={<XCircle />} title="This link is incomplete">
        <p>Open the link from your email again, or request a new one.</p>
        <Link to="/forgot-password" className={cn(buttonVariants(), primaryButton)}>
          Request a new link
        </Link>
      </AuthShell>
    );
  }
  if (done) {
    return (
      <AuthShell icon={<CheckCircle2 />} title="Password updated">
        <p>Your new password is set and every other device has been signed out.</p>
        <Link to="/onboarding" className={cn(buttonVariants(), primaryButton)}>
          Sign in
        </Link>
      </AuthShell>
    );
  }
  return (
    <AuthShell icon={<KeyRound />} title="Choose a new password">
      <form onSubmit={submit} className="space-y-3">
        <div className="space-y-1.5">
          <Label htmlFor="new-password">New password</Label>
          <Input
            id="new-password"
            type="password"
            autoComplete="new-password"
            minLength={8}
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="At least 8 characters"
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="confirm-password">Confirm new password</Label>
          <Input
            id="confirm-password"
            type="password"
            autoComplete="new-password"
            minLength={8}
            required
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
          />
        </div>
        <Button type="submit" disabled={busy} className={primaryButton}>
          {busy ? "Saving…" : "Set new password"}
        </Button>
      </form>
    </AuthShell>
  );
}
