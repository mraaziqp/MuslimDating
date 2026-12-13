import { useEffect, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { Bell, CalendarClock, HeartHandshake, LifeBuoy, MessageCircle, MessageSquareOff, Send, Shield, XCircle } from "lucide-react";
import { EmptyState, ErrorState, PageHeader, PageLoader } from "../components/shared/PageState";
import { useAsync } from "../hooks/useAsync";
import { announceActivityChanged } from "../lib/activity";
import { api } from "../lib/api";
import type { NotificationKind } from "../lib/constants";
import { timeAgo } from "../lib/format";
import { cn } from "../lib/utils";

const ICONS: Record<NotificationKind, ReactNode> = {
  REQUEST_RECEIVED: <Send />,
  WALI_APPROVAL_NEEDED: <Shield />,
  REQUEST_DECLINED: <XCircle />,
  CHAT_OPENED: <HeartHandshake />,
  NEW_MESSAGE: <MessageCircle />,
  CHAT_CLOSING_SOON: <CalendarClock />,
  CHAT_CLOSED: <MessageSquareOff />,
  SAFETY_CASE_REPLY: <LifeBuoy />,
};

export function NotificationsPage() {
  const list = useAsync(() => api.notifications(), []);
  const unread = list.data?.unread ?? 0;

  // Seeing the list counts as reading it. The dots stay for this visit so new items stand out.
  useEffect(() => {
    if (unread === 0) return;
    void api.markNotificationsRead().then(announceActivityChanged, () => undefined);
  }, [unread]);

  return (
    <div className="mx-auto max-w-2xl space-y-5 px-4 py-6 sm:py-10">
      <PageHeader title="Notifications" description="Requests, approvals and chat activity. Older notifications are cleared after a few months." />
      {list.error && <ErrorState error={list.error} onRetry={() => void list.reload()} />}
      {list.loading && !list.data && <PageLoader />}
      {list.data &&
        (list.data.items.length === 0 ? (
          <EmptyState icon={<Bell />} title="Nothing yet" description="We'll let you know here when something needs you." />
        ) : (
          <ul className="divide-y divide-cream-200 overflow-hidden rounded-3xl border border-cream-200 bg-white">
            {list.data.items.map((n) => (
              <li key={n.id}>
                <Link
                  to={n.link}
                  className={cn("flex items-start gap-3 px-4 py-3.5 transition-colors hover:bg-cream-50 sm:px-5", !n.read && "bg-brand-50/40")}
                >
                  <span
                    className={cn(
                      "mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-2xl [&_svg]:size-4.5",
                      n.kind === "CHAT_CLOSING_SOON" ? "bg-gold-50 text-gold-700" : "bg-brand-50 text-brand-700",
                    )}
                  >
                    {ICONS[n.kind]}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium text-slate-900">{n.title}</span>
                    <span className="block text-sm text-slate-600">{n.body}</span>
                    <span className="mt-0.5 block text-xs text-slate-400">{timeAgo(n.createdAt)}</span>
                  </span>
                  {!n.read && <span className="mt-2 size-2 shrink-0 rounded-full bg-brand-600" aria-label="New" />}
                </Link>
              </li>
            ))}
          </ul>
        ))}
    </div>
  );
}
