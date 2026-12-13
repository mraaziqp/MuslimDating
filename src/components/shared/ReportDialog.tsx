import { useState } from "react";
import { toast } from "sonner";
import { api, errorMessage } from "../../lib/api";
import { REPORT_CATEGORIES, REPORT_CATEGORY_INFO, type ReportCategory } from "../../lib/constants";
import { Button } from "../ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "../ui/dialog";
import { Label } from "../ui/label";
import { NativeSelect } from "../ui/native-select";
import { Textarea } from "../ui/textarea";

interface ReportDialogProps {
  userId: string;
  name: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Called only after a report was actually submitted (not when the dialog is dismissed). */
  onReported?: () => void;
  /** Called when the member also chose to block (after the block succeeded). */
  onBlocked?: () => void;
  /** A specific message being reported; a copy is kept with the report as evidence. */
  message?: { id: string; text: string };
  /** Offer "also block" (default true). */
  allowBlock?: boolean;
}

export function ReportDialog({
  userId,
  name,
  open,
  onOpenChange,
  onReported,
  onBlocked,
  message,
  allowBlock = true,
}: ReportDialogProps) {
  const [category, setCategory] = useState<ReportCategory | "">("");
  const [reason, setReason] = useState("");
  const [alsoBlock, setAlsoBlock] = useState(allowBlock);
  const [submitting, setSubmitting] = useState(false);
  const valid = category !== "" && reason.trim().length >= 10;

  const submit = async () => {
    setSubmitting(true);
    try {
      if (category === "") return;
      await api.report({ reportedId: userId, category, reason: reason.trim(), messageId: message?.id });
      let blocked = false;
      if (allowBlock && alsoBlock) {
        try {
          await api.setBlocked(userId, true);
          blocked = true;
        } catch (err) {
          toast.error(`Your report was sent, but blocking failed: ${errorMessage(err)}`);
        }
      }
      toast.success(
        blocked
          ? `Report submitted and ${name} is blocked. Our moderators will review it confidentially.`
          : "Report submitted. Our moderators will review it confidentially.",
      );
      if (blocked) onBlocked?.();
      setReason("");
      setCategory("");
      onReported?.();
      onOpenChange(false);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{message ? "Report this message" : `Report ${name}`}</DialogTitle>
          <DialogDescription>
            Reports are confidential: {name} won't be told who reported them. If you are in danger, call 10111 or 112
            first.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          {message && (
            <blockquote className="max-h-28 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm whitespace-pre-wrap text-slate-700">
              {message.text}
            </blockquote>
          )}
          <Label htmlFor="report-category">What kind of problem is it?</Label>
          <NativeSelect
            id="report-category"
            value={category}
            onChange={(e) => setCategory(REPORT_CATEGORIES.find((c) => c === e.target.value) ?? "")}
          >
            <option value="" disabled>
              Choose one…
            </option>
            {REPORT_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {REPORT_CATEGORY_INFO[c].label}
              </option>
            ))}
          </NativeSelect>
          {category !== "" && <p className="text-xs text-slate-500">{REPORT_CATEGORY_INFO[category].hint}</p>}
          <Label htmlFor="report-reason" className="pt-1">
            What happened?
          </Label>
          <Textarea
            id="report-reason"
            rows={4}
            maxLength={1000}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Describe the behaviour (at least 10 characters)…"
          />
          {allowBlock && (
            <label className="flex cursor-pointer items-start gap-2.5 pt-1 text-sm text-slate-600">
              <input
                type="checkbox"
                checked={alsoBlock}
                onChange={(e) => setAlsoBlock(e.target.checked)}
                className="mt-0.5 size-4 shrink-0 accent-brand-700"
              />
              <span>Also block {name}. You won't see each other and any open request or chat closes.</span>
            </label>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button variant="destructive" disabled={!valid || submitting} onClick={submit}>
            {submitting ? "Submitting…" : "Submit report"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
