import { useState } from "react";
import { AlertTriangle, CheckCircle2, Flag, LifeBuoy } from "lucide-react";
import { toast } from "sonner";
import { useAsync, usePolling } from "../../hooks/useAsync";
import { api, errorMessage } from "../../lib/api";
import { REPORT_CATEGORY_INFO, SAFETY_CASE_SUBJECT_LABELS, type ReportSeverity } from "../../lib/constants";
import type { AdminSafetyCase, AdminUserRow, ReportRow } from "../../lib/contracts";
import { timeAgo } from "../../lib/format";
import { cn } from "../../lib/utils";
import { ConfirmDialog } from "../shared/ConfirmDialog";
import { EmptyState, ErrorState, PageLoader } from "../shared/PageState";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { NativeSelect } from "../ui/native-select";
import { Textarea } from "../ui/textarea";
import { AccountActionDialog } from "./AccountActionDialog";
import { AccountStatusBadge } from "./UserDirectory";

export function ModerationQueue() {
  const queue = useAsync(() => api.admin.moderation(), []);
  usePolling(() => void queue.reload({ silent: true }), 30_000);
  const [managing, setManaging] = useState<AdminUserRow | null>(null);
  const [resolving, setResolving] = useState<ReportRow | null>(null);
  const [note, setNote] = useState("");
  const [actionTaken, setActionTaken] = useState("");
  const [answering, setAnswering] = useState<AdminSafetyCase | null>(null);
  const [outcome, setOutcome] = useState<"UPHELD" | "OVERTURNED" | "ANSWERED">("ANSWERED");
  const [response, setResponse] = useState("");

  if (queue.loading && !queue.data) return <PageLoader label="Loading moderation queue…" />;
  if (queue.error || !queue.data) return <ErrorState error={queue.error ?? new Error("No data")} onRetry={() => void queue.reload()} />;
  const { reports, flagged, cases } = queue.data;

  const openAnswer = (c: AdminSafetyCase) => {
    setOutcome(c.kind === "APPEAL" ? "UPHELD" : "ANSWERED");
    setResponse("");
    setAnswering(c);
  };

  const openManage = async (userId: string) => {
    try {
      setManaging((await api.admin.userDetail(userId)).account);
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  const markReviewed = async (report: ReportRow) => {
    try {
      await api.admin.updateReport(report.id, { status: "REVIEWED", note: null });
      toast.success("Marked as reviewed.");
      void queue.reload({ silent: true });
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
      <section className="space-y-3">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-800">
          <Flag className="size-4 text-red-600" /> Open reports ({reports.length})
        </h3>
        {reports.length === 0 ? (
          <EmptyState icon={<CheckCircle2 />} title="No open reports" description="The community is in good shape." />
        ) : (
          reports.map((report) => (
            <article key={report.id} className="space-y-3 rounded-2xl border border-slate-100 bg-white p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="font-semibold text-slate-900">
                    {report.reported.displayName} <span className="font-normal text-slate-500">({report.reported.email})</span>
                  </p>
                  <p className="text-xs text-slate-500">
                    Reported by {report.reporter.displayName} · {timeAgo(report.createdAt)}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <SeverityBadge severity={report.severity} />
                  <span className="inline-flex h-5 items-center rounded-full bg-slate-100 px-2 text-[11px] font-semibold text-slate-700">
                    {REPORT_CATEGORY_INFO[report.category].label}
                  </span>
                  <AccountStatusBadge status={report.reported.accountStatus} />
                  <span className="inline-flex h-5 items-center rounded-full border border-slate-200 px-2 text-[11px] font-semibold text-slate-600">
                    {report.status === "PENDING" ? "Pending" : "Reviewed"}
                  </span>
                </div>
              </div>
              <p className="rounded-xl bg-slate-50 p-3 text-sm whitespace-pre-wrap text-slate-700">{report.reason}</p>
              {report.messageExcerpt && (
                <blockquote className="rounded-xl border-l-4 border-red-300 bg-red-50/60 px-3 py-2 text-sm whitespace-pre-wrap text-slate-800">
                  <span className="mb-1 block text-[11px] font-semibold tracking-wide text-red-700 uppercase">Reported message</span>
                  {report.messageExcerpt}
                </blockquote>
              )}
              {report.resolutionNote && <p className="text-xs text-slate-500">Note: {report.resolutionNote}</p>}
              {report.reviewedBy && report.reviewedAt && (
                <p className="text-xs text-slate-500">
                  Reviewed by {report.reviewedBy} · {timeAgo(report.reviewedAt)}
                </p>
              )}
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="destructive" onClick={() => void openManage(report.reported.id)}>
                  Take action on user
                </Button>
                {report.status === "PENDING" && (
                  <Button size="sm" variant="outline" onClick={() => void markReviewed(report)}>
                    Mark reviewed
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setNote("");
                    setActionTaken("");
                    setResolving(report);
                  }}
                >
                  Resolve
                </Button>
              </div>
            </article>
          ))
        )}
      </section>

      <div className="space-y-6">
        <section className="space-y-3">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-800">
            <LifeBuoy className="size-4 text-brand-700" /> Appeals & help requests ({cases.length})
          </h3>
          {cases.length === 0 ? (
            <p className="rounded-2xl border border-dashed border-slate-200 bg-white p-4 text-sm text-slate-500">Nothing waiting.</p>
          ) : (
            cases.map((c) => (
              <article key={c.id} className="space-y-2 rounded-2xl border border-slate-100 bg-white p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate font-medium text-slate-900">{c.member.displayName}</p>
                    <p className="truncate text-xs text-slate-500">
                      {c.kind === "APPEAL" ? "Appeal" : "Help"} · {SAFETY_CASE_SUBJECT_LABELS[c.subject]} · {timeAgo(c.createdAt)}
                    </p>
                  </div>
                  <AccountStatusBadge status={c.member.accountStatus} />
                </div>
                <p className="rounded-xl bg-slate-50 p-3 text-sm whitespace-pre-wrap text-slate-700">{c.message}</p>
                <div className="flex gap-2">
                  <Button size="sm" className="flex-1" onClick={() => openAnswer(c)}>
                    {c.kind === "APPEAL" ? "Decide" : "Reply"}
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => void openManage(c.member.id)}>
                    Account
                  </Button>
                </div>
              </article>
            ))
          )}
        </section>

        <section className="space-y-3">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-800">
            <AlertTriangle className="size-4 text-amber-600" /> Unusual activity ({flagged.length})
          </h3>
          {flagged.length === 0 ? (
            <p className="rounded-2xl border border-dashed border-slate-200 bg-white p-4 text-sm text-slate-500">No accounts flagged.</p>
          ) : (
            flagged.map((item) => (
              <article key={item.user.id} className="space-y-2 rounded-2xl border border-amber-100 bg-white p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate font-medium text-slate-900">{item.user.displayName}</p>
                    <p className="truncate text-xs text-slate-500">{item.user.email}</p>
                  </div>
                  <AccountStatusBadge status={item.user.accountStatus} />
                </div>
                <ul className="space-y-1 text-xs text-amber-900">
                  {item.signals.map((signal) => (
                    <li key={signal} className="flex items-center gap-1.5">
                      <AlertTriangle className="size-3" /> {signal}
                    </li>
                  ))}
                </ul>
                <Button size="sm" variant="outline" className="w-full" onClick={() => void openManage(item.user.id)}>
                  Review account
                </Button>
              </article>
            ))
          )}
        </section>
      </div>

      <ConfirmDialog
        open={resolving !== null}
        onOpenChange={(open) => !open && setResolving(null)}
        title="Resolve report"
        description="Resolved reports leave the queue. The note is stored with the report and in the audit trail."
        confirmLabel="Resolve"
        onConfirm={async () => {
          if (!resolving) return;
          try {
            await api.admin.updateReport(resolving.id, {
              status: "RESOLVED",
              note: note.trim() || null,
              actionTaken: actionTaken.trim() || null,
            });
            toast.success("Report resolved.");
            void queue.reload({ silent: true });
          } catch (err) {
            toast.error(errorMessage(err));
          }
        }}
      >
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="action-taken">Action taken</Label>
            <Input
              id="action-taken"
              maxLength={200}
              value={actionTaken}
              onChange={(e) => setActionTaken(e.target.value)}
              placeholder="e.g. Warned, Suspended 7 days, No action"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="resolution-note">Resolution note</Label>
            <Textarea id="resolution-note" rows={3} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
          <p className="text-xs text-slate-500">The reporter sees only that their report was closed, never these notes.</p>
        </div>
      </ConfirmDialog>

      <ConfirmDialog
        open={answering !== null}
        onOpenChange={(open) => !open && setAnswering(null)}
        title={answering?.kind === "APPEAL" ? "Decide this appeal" : "Reply to this request"}
        description="The member sees your reply in their Safety Centre. Overturning an account suspension or ban reinstates the account."
        confirmLabel="Send"
        confirmDisabled={response.trim().length < 5}
        onConfirm={async () => {
          if (!answering) return;
          await api.admin.resolveSafetyCase(answering.id, { outcome, response: response.trim() });
          toast.success("Reply sent.");
          void queue.reload({ silent: true });
        }}
      >
        <div className="space-y-3">
          {answering?.kind === "APPEAL" && (
            <div className="space-y-1.5">
              <Label htmlFor="case-outcome">Decision</Label>
              <NativeSelect
                id="case-outcome"
                value={outcome}
                onChange={(e) => setOutcome(e.target.value === "OVERTURNED" ? "OVERTURNED" : "UPHELD")}
              >
                <option value="UPHELD">Uphold the original decision</option>
                <option value="OVERTURNED">Overturn it</option>
              </NativeSelect>
            </div>
          )}
          <div className="space-y-1.5">
            <Label htmlFor="case-response">Reply to the member</Label>
            <Textarea id="case-response" rows={4} maxLength={2000} value={response} onChange={(e) => setResponse(e.target.value)} />
          </div>
        </div>
      </ConfirmDialog>

      <AccountActionDialog user={managing} onClose={() => setManaging(null)} onUpdated={() => void queue.reload({ silent: true })} />
    </div>
  );
}

const SEVERITY_STYLES: Record<ReportSeverity, string> = {
  CRITICAL: "bg-red-600 text-white",
  HIGH: "bg-red-100 text-red-800",
  MEDIUM: "bg-amber-100 text-amber-900",
  LOW: "bg-slate-100 text-slate-600",
};

function SeverityBadge({ severity }: { severity: ReportSeverity }) {
  return (
    <span className={cn("inline-flex h-5 items-center rounded-full px-2 text-[11px] font-bold", SEVERITY_STYLES[severity])}>
      {severity.charAt(0) + severity.slice(1).toLowerCase()}
    </span>
  );
}
