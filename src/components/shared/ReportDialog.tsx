import { useState } from "react";
import { toast } from "sonner";
import { api, errorMessage } from "../../lib/api";
import { Button } from "../ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "../ui/dialog";
import { Label } from "../ui/label";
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
}

export function ReportDialog({ userId, name, open, onOpenChange, onReported, onBlocked }: ReportDialogProps) {
  const [reason, setReason] = useState("");
  const [alsoBlock, setAlsoBlock] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const valid = reason.trim().length >= 10;

  const submit = async () => {
    setSubmitting(true);
    try {
      await api.report({ reportedId: userId, reason: reason.trim() });
      let blocked = false;
      if (alsoBlock) {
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
          <DialogTitle>Report {name}</DialogTitle>
          <DialogDescription>
            Reports are confidential. {name} won't be told who reported them, and they will no longer appear in your matches.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          <Label htmlFor="report-reason">What happened?</Label>
          <Textarea
            id="report-reason"
            rows={4}
            maxLength={1000}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Describe the behaviour (at least 10 characters)…"
          />
          <label className="flex cursor-pointer items-start gap-2.5 pt-1 text-sm text-slate-600">
            <input
              type="checkbox"
              checked={alsoBlock}
              onChange={(e) => setAlsoBlock(e.target.checked)}
              className="mt-0.5 size-4 shrink-0 accent-brand-700"
            />
            <span>Also block {name}. You won't see each other and any open request or chat closes.</span>
          </label>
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
