import { toast } from "sonner";
import { api, errorMessage } from "../../lib/api";
import { ConfirmDialog } from "./ConfirmDialog";

interface BlockDialogProps {
  userId: string;
  name: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Called after the block succeeded. */
  onBlocked?: () => void;
}

/** Blocking is private and immediate; it can be undone from Account & privacy. */
export function BlockDialog({ userId, name, open, onOpenChange, onBlocked }: BlockDialogProps) {
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      title={`Block ${name}?`}
      destructive
      confirmLabel="Block"
      description={
        <>
          You won't see each other in discovery and neither of you can send a request. Any open request or chat
          between you closes. {name} is not told. You can unblock from Account &amp; privacy.
        </>
      }
      onConfirm={async () => {
        try {
          await api.setBlocked(userId, true);
        } catch (err) {
          toast.error(errorMessage(err));
          throw err;
        }
        toast.success(`${name} is blocked.`);
        onBlocked?.();
      }}
    />
  );
}
