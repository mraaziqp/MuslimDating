import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  Bookmark,
  CircleHelp,
  RefreshCw,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Sparkles,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { FilterSheet } from "../components/discover/FilterSheet";
import { GateNotice, gateBlockReason } from "../components/discover/GateNotice";
import { GuardianPrompt } from "../components/family/GuardianChecklist";
import { ProfileGridCard } from "../components/discover/ProfileGridCard";
import { ProfileSheet } from "../components/discover/ProfileSheet";
import {
  EMPTY_FILTERS,
  activeFilters,
  toQuery,
  withoutFilter,
  type DiscoverFilters,
} from "../components/discover/filters";
import { EmptyState, ErrorState, PageLoader } from "../components/shared/PageState";
import { BlockDialog } from "../components/shared/BlockDialog";
import { ReportDialog } from "../components/shared/ReportDialog";
import { Badge } from "../components/ui/badge";
import { Button, buttonVariants } from "../components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "../components/ui/dialog";
import { Input } from "../components/ui/input";
import { useCurrentUser } from "../context/AuthContext";
import { useAsync } from "../hooks/useAsync";
import { useDebouncedValue } from "../hooks/useElementWidth";
import { ApiError, api, errorMessage } from "../lib/api";
import { compatibility } from "../lib/compatibility";
import { MAX_ACTIVE_CHATS, MAX_PENDING_OUTGOING } from "../lib/constants";
import type { DiscoverProfile, FeedGate } from "../lib/contracts";
import { cn } from "../lib/utils";

type Tab = "today" | "browse" | "saved";
/** Why a profile has left every list for the rest of this visit. */
type GoneReason = "passed" | "requested" | "reported" | "blocked" | "unavailable";

type LastAction =
  | { kind: "pass"; profile: DiscoverProfile }
  | { kind: "request"; profile: DiscoverProfile; connectionId: string };

const PAGE_SIZE = 12;

/** The introduction process, shown once to new seekers and from the help button. */
const INTRO_STEPS = [
  {
    title: "Read the biodata",
    body: "Faith, family, education and what each person is looking for. Photos stay private until you both agree inside a chaperoned chat.",
  },
  {
    title: "Request an introduction",
    body: "If your wali vets your requests, it goes to them first. The other person, and their wali where one is involved, then decide.",
  },
  {
    title: "Talk with a mahram present",
    body: "Once everyone agrees, a mahram is assigned and the conversation opens in the family lounge.",
  },
  {
    title: "Involve your families and make istikhara",
    body: "Take your time, keep it purposeful, and end things kindly if it is not right.",
  },
] as const;
const INTRO_KEY = "nikahpath_discover_intro_seen";
const TABS: readonly Tab[] = ["today", "browse", "saved"];

const OPEN_GATE: FeedGate = {
  readinessCompleted: true,
  needsWali: false,
  activeChats: 0,
  pendingOutgoing: 0,
  maxActiveChats: MAX_ACTIVE_CHATS,
  maxPendingOutgoing: MAX_PENDING_OUTGOING,
};

function stored(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function store(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Storage unavailable (private mode): the preference lasts for this visit only.
  }
}

function mergeById(existing: DiscoverProfile[], incoming: DiscoverProfile[]): { merged: DiscoverProfile[]; added: number } {
  const known = new Set(existing.map((p) => p.id));
  const fresh = incoming.filter((p) => !known.has(p.id));
  return { merged: [...existing, ...fresh], added: fresh.length };
}

interface BrowseState {
  profiles: DiscoverProfile[];
  total: number;
  passedCount: number;
  hasMore: boolean;
  loading: boolean;
  loadingMore: boolean;
  error: Error | null;
}

const EMPTY_BROWSE: BrowseState = {
  profiles: [],
  total: 0,
  passedCount: 0,
  hasMore: false,
  loading: true,
  loadingMore: false,
  error: null,
};

export function DiscoverPage() {
  const user = useCurrentUser();
  const isSeeker = user.role === "SOLO" || user.role === "DEPENDENT";

  const [params, setParams] = useSearchParams();
  const requestedTab = params.get("tab");
  const tab: Tab = TABS.find((t) => t === requestedTab) ?? "today";
  const setTab = (next: Tab) => setParams(next === "today" ? {} : { tab: next }, { replace: true });


  const [filters, setFilters] = useState<DiscoverFilters>(EMPTY_FILTERS);
  const debouncedFilters = useDebouncedValue(filters, 350);
  const query = useMemo(() => toQuery(debouncedFilters), [debouncedFilters]);
  const queryKey = JSON.stringify(query);
  const chips = activeFilters(filters);
  const filterCount = chips.length + (filters.q.trim() ? 1 : 0);

  const [gate, setGate] = useState<FeedGate>(OPEN_GATE);
  const [gone, setGone] = useState<ReadonlyMap<string, GoneReason>>(new Map());

  const [detail, setDetail] = useState<DiscoverProfile | null>(null);
  const [reporting, setReporting] = useState<DiscoverProfile | null>(null);
  const [blocking, setBlocking] = useState<DiscoverProfile | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [sending, setSending] = useState<string | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [introOpen, setIntroOpen] = useState(() => isSeeker && stored(INTRO_KEY) === null);

  // ── Data ────────────────────────────────────────────────────────────────────

  const today = useAsync(async () => {
    const feed = await api.feed();
    setGate(feed.gate);
    return feed.profiles;
  }, []);
  const saved = useAsync(async () => (await api.savedProfiles()).profiles, []);

  const [browse, setBrowse] = useState<BrowseState>(EMPTY_BROWSE);
  const browseRequest = useRef(0);
  const latest = useRef({ browse, gone, query });
  latest.current = { browse, gone, query };

  const browseNeeded = tab === "browse";

  const loadBrowse = useCallback(
    async (mode: "replace" | "append") => {
      const id = ++browseRequest.current;
      const held = latest.current;
      setBrowse((s) => ({ ...s, loading: mode === "replace", loadingMore: mode === "append", error: null }));

      // Passing and requesting both remove a profile from
      // the server's result set, so "the next page" is whatever follows the
      // profiles we still hold that the server still counts.
      let offset = 0;
      if (mode === "append") {
        if (!isSeeker) offset = held.browse.profiles.length;
        else offset = held.browse.profiles.filter((p) => !held.gone.has(p.id)).length;
      }

      try {
        const res = await api.searchSeekers({ ...held.query, pageSize: PAGE_SIZE, offset });
        if (id !== browseRequest.current) return;
        setGate(res.gate);
        setBrowse((s) => {
          const { merged, added } =
            mode === "replace" ? { merged: res.profiles, added: res.profiles.length } : mergeById(s.profiles, res.profiles);
          return {
            profiles: merged,
            total: res.total,
            passedCount: res.passedCount,
            hasMore: res.profiles.length === PAGE_SIZE && added > 0,
            loading: false,
            loadingMore: false,
            error: null,
          };
        });
      } catch (err) {
        if (id !== browseRequest.current) return;
        const error = err instanceof Error ? err : new Error("Failed to load profiles");
        if (mode === "append") toast.error(error.message);
        setBrowse((s) => ({
          ...s,
          loading: false,
          loadingMore: false,
          hasMore: mode === "append" ? false : s.hasMore,
          error: mode === "replace" ? error : null,
        }));
      }
    },
    [isSeeker],
  );

  useEffect(() => {
    if (browseNeeded) void loadBrowse("replace");
  }, [browseNeeded, queryKey, loadBrowse]);

  // ── Derived lists ───────────────────────────────────────────────────────────

  const present = (profiles: DiscoverProfile[] | null) => (profiles ?? []).filter((p) => !gone.has(p.id));
  const todayList = present(today.data);
  const browseList = present(browse.profiles);
  const savedList = present(saved.data);
  const tabList = tab === "today" ? todayList : tab === "browse" ? browseList : savedList;

  const blockedReason = isSeeker
    ? gateBlockReason(gate)
    : "Preview mode: only seeker accounts can request introductions or keep a shortlist.";

  // ── Mutations ───────────────────────────────────────────────────────────────

  const markGone = (id: string, reason: GoneReason) => setGone((prev) => new Map(prev).set(id, reason));
  const restore = (id: string) =>
    setGone((prev) => {
      const next = new Map(prev);
      next.delete(id);
      return next;
    });

  /** Applies a change to one profile wherever it is currently shown. */
  const patchProfile = (id: string, change: Partial<DiscoverProfile>) => {
    const patch = (list: DiscoverProfile[] | null) => (list ? list.map((p) => (p.id === id ? { ...p, ...change } : p)) : list);
    today.setData(patch);
    setBrowse((s) => ({ ...s, profiles: patch(s.profiles) ?? s.profiles }));
    saved.setData(patch);
    setDetail((open) => (open?.id === id ? { ...open, ...change } : open));
  };

  /** Keeps the saved flag (and the shortlist itself) consistent across all three tabs. A note only exists while saved. */
  const applySaved = (profile: DiscoverProfile, isSaved: boolean, note: string | null = null) => {
    patchProfile(profile.id, { saved: isSaved, note: isSaved ? note : null });
    saved.setData((list) => {
      const others = (list ?? []).filter((p) => p.id !== profile.id);
      return isSaved ? [{ ...profile, saved: true, note }, ...others] : others;
    });
  };

  /** Restores a save that an action replaced, including the note that went with it. */
  const resave = async (profile: DiscoverProfile) => {
    await api.react(profile.id, "SAVED");
    if (profile.note) await api.saveNote(profile.id, profile.note);
    applySaved(profile, true, profile.note);
  };

  const saveNote = async (profile: DiscoverProfile, text: string) => {
    const note = text.trim() || null;
    if (note === profile.note) return;
    patchProfile(profile.id, { note });
    try {
      await api.saveNote(profile.id, note);
      toast.success(note ? "Note saved. Only you can see it." : "Note removed.");
    } catch (err) {
      patchProfile(profile.id, { note: profile.note });
      toast.error(errorMessage(err));
    }
  };

  const pass = async (profile: DiscoverProfile) => {
    markGone(profile.id, "passed");
    const action: LastAction = { kind: "pass", profile };
    setDetail(null);
    if (!isSeeker) return;
    try {
      await api.react(profile.id, "PASSED");
      toast(`${profile.displayName} is hidden. They are never told.`, {
        action: { label: "Undo", onClick: () => void undo(action) },
      });
    } catch (err) {
      restore(profile.id);
      toast.error(errorMessage(err));
    }
  };

  const toggleSave = async (profile: DiscoverProfile) => {
    const next = !profile.saved;
    applySaved(profile, next);
    try {
      if (next) await api.react(profile.id, "SAVED");
      else await api.clearReaction(profile.id);
    } catch (err) {
      applySaved(profile, !next, profile.note);
      toast.error(errorMessage(err));
    }
  };

  const undo = async (action: LastAction) => {
    const { profile } = action;
    try {
      if (action.kind === "pass") {
        restore(profile.id);
        if (isSeeker) {
          // A pass replaced whatever reaction was there, so put the save back if there was one.
          if (profile.saved) await resave(profile);
          else await api.clearReaction(profile.id);
        }
      } else {
        await api.withdraw(action.connectionId);
        restore(profile.id);
        setGate((g) => ({ ...g, pendingOutgoing: Math.max(0, g.pendingOutgoing - 1) }));
        // Sending a request took them off the shortlist; put them back where they were.
        if (profile.saved) await resave(profile);
        toast.info(`Introduction request to ${profile.displayName} withdrawn.`);
      }
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  const sendRequest = async (profile: DiscoverProfile) => {
    if (blockedReason) {
      setNotice(blockedReason);
      return;
    }
    setSending(profile.id);
    markGone(profile.id, "requested");
    setDetail(null);
    try {
      const connection = await api.requestConnection(profile.id);
      const action: LastAction = { kind: "request", profile, connectionId: connection.id };
        setGate((g) => ({ ...g, pendingOutgoing: g.pendingOutgoing + 1 }));
      if (profile.saved) applySaved(profile, false);
      toast.success(
        connection.status === "PENDING_MALE_PARENT"
          ? `Sent to your wali first. They review it before ${profile.displayName} sees it.`
          : `Introduction requested. ${profile.displayName}${profile.waliInvolved ? " and their wali" : ""} will decide.`,
        { action: { label: "Undo", onClick: () => void undo(action) } },
      );
    } catch (err) {
      const code = err instanceof ApiError ? err.code : "";
      if (code === "RECIPIENT_UNAVAILABLE" || code === "CONNECTION_EXISTS") {
        markGone(profile.id, "unavailable");
        toast.error(errorMessage(err));
      } else {
        restore(profile.id);
        if (code === "ACTIVE_CHAT_LIMIT" || code === "PENDING_LIMIT" || code === "WALI_REQUIRED" || code === "READINESS_REQUIRED") {
          setNotice(errorMessage(err));
        } else {
          toast.error(errorMessage(err));
        }
      }
    } finally {
      setSending(null);
    }
  };

  const bringBackPassed = async () => {
    try {
      await api.resetPasses();
      setGone((prev) => new Map([...prev].filter(([, reason]) => reason !== "passed")));
      void today.reload({ silent: true });
      if (browseNeeded) void loadBrowse("replace");
      toast.success("Hidden profiles are back.");
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  const introVisible = introOpen;

  const closeIntro = () => {
    setIntroOpen(false);
    store(INTRO_KEY, "1");
  };

  // ── Rendering ───────────────────────────────────────────────────────────────

  const loading = tab === "today" ? today.loading && !today.data : tab === "browse" ? browse.loading : saved.loading && !saved.data;
  const error = tab === "today" ? today.error : tab === "browse" ? browse.error : saved.error;
  const retry = () => {
    if (tab === "today") void today.reload();
    else if (tab === "browse") void loadBrowse("replace");
    else void saved.reload();
  };
  const passedThisVisit = [...gone.values()].some((reason) => reason === "passed");
  const canBringBack = isSeeker && (browse.passedCount > 0 || passedThisVisit);

  const emptyState = () => {
    if (tab === "saved") {
      return (
        <EmptyState
          icon={<Bookmark />}
          title="Your shortlist is empty"
          description="Add someone to your shortlist to come back to them while you make istikhara or talk to your family."
          action={
            <Button onClick={() => setTab("browse")} className="bg-brand-600 text-white hover:bg-brand-700">
              Browse profiles
            </Button>
          }
        />
      );
    }
    if (tab === "today") {
      return (
        <EmptyState
          icon={<Sparkles />}
          title="That's everyone for today"
          description="Your picks refresh every day. In the meantime you can browse everyone who is available."
          action={
            <div className="flex flex-wrap justify-center gap-2">
              <Button onClick={() => setTab("browse")} className="bg-brand-600 text-white hover:bg-brand-700">
                <Search /> Browse everyone
              </Button>
              <Link to="/requests" className={buttonVariants({ variant: "outline" })}>
                View your requests
              </Link>
            </div>
          }
        />
      );
    }
    return (
      <EmptyState
        icon={<Sparkles />}
        title={chips.length > 0 || filters.q ? "No one matches these filters" : "You have seen everyone for now"}
        description={
          chips.length > 0 || filters.q
            ? "Try widening your filters. New members join regularly."
            : "New members join regularly — check back soon, or revisit the profiles you saved."
        }
        action={
          <div className="flex flex-wrap justify-center gap-2">
            {(chips.length > 0 || filters.q) && (
              <Button variant="outline" onClick={() => setFilters(EMPTY_FILTERS)}>
                <RotateCcw /> Clear filters
              </Button>
            )}
            {canBringBack && (
              <Button variant="outline" onClick={() => void bringBackPassed()}>
                <RefreshCw /> Show hidden profiles again
              </Button>
            )}
          </div>
        }
      />
    );
  };

  const tabButton = (value: Tab, label: string, count?: number) => (
    <button
      key={value}
      type="button"
      role="tab"
      aria-selected={tab === value}
      onClick={() => setTab(value)}
      className={cn(
        "flex h-9 flex-1 items-center justify-center gap-1.5 rounded-xl px-2 text-sm font-semibold whitespace-nowrap transition-colors sm:px-3",
        tab === value ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-800",
      )}
    >
      {label}
      {count !== undefined && count > 0 && (
        <span className={cn("rounded-full px-1.5 text-xs", tab === value ? "bg-brand-100 text-brand-700" : "bg-slate-200 text-slate-600")}>
          {count}
        </span>
      )}
    </button>
  );

  const body = () => {
    if (loading) return <PageLoader label="Finding profiles…" />;
    if (error) return <ErrorState error={error} onRetry={retry} />;

    if (tabList.length === 0) return emptyState();
    return (
      <>
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {tabList.map((profile) => (
            <ProfileGridCard
              key={profile.id}
              profile={profile}
              compatibility={compatibility(user, profile)}
              onOpen={setDetail}
              onInterested={(p) => void sendRequest(p)}
              onPass={tab === "saved" ? (p) => void toggleSave(p) : (p) => void pass(p)}
              passLabel={tab === "saved" ? "Remove" : "Not for me"}
              onToggleSave={isSeeker && tab !== "saved" ? (p) => void toggleSave(p) : undefined}
              requestDisabled={!isSeeker}
              busy={sending === profile.id}
            />
          ))}
        </div>
        {tab === "browse" && browse.hasMore && (
          <div className="pt-2 text-center">
            <Button variant="outline" className="h-10 rounded-xl px-5" disabled={browse.loadingMore} onClick={() => void loadBrowse("append")}>
              {browse.loadingMore ? (
                <>
                  <RefreshCw className="animate-spin" /> Loading…
                </>
              ) : (
                "Show more profiles"
              )}
            </Button>
          </div>
        )}
      </>
    );
  };

  return (
    <div
      className={cn(
        "mx-auto flex w-full max-w-6xl flex-col gap-3 px-4 pt-3 sm:gap-4 sm:px-6 sm:pt-6",
      )}
    >
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-brand-950 sm:text-3xl">Introductions</h1>
          <p className="max-w-2xl text-sm text-slate-600">
            Read biodata with your family in mind. Every introduction needs the other person's consent, their wali's approval where
            one is involved, and a mahram before any conversation.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!isSeeker && <Badge className="h-7 bg-purple-100 px-3 text-purple-800">Preview mode</Badge>}
          <Badge variant="outline" className="h-7 bg-white px-3 text-slate-600">
            {gate.activeChats}/{gate.maxActiveChats} conversations
          </Badge>
          <Badge variant="outline" className="h-7 bg-white px-3 text-slate-600">
            {gate.pendingOutgoing}/{gate.maxPendingOutgoing} requests waiting
          </Badge>
        </div>
      </header>

      {isSeeker && <GateNotice gate={gate} />}
      <GuardianPrompt user={user} />

      {/* Stacked on phones and tablets; side by side on wide screens. */}
      <div className="flex shrink-0 flex-col gap-3 lg:flex-row lg:items-center lg:gap-4">
        <div role="tablist" aria-label="Introductions" className="flex shrink-0 gap-1 rounded-2xl bg-slate-200/70 p-1 sm:max-w-md lg:w-96">
          {tabButton("today", "Suggested", todayList.length)}
          {tabButton("browse", "Browse")}
          {tabButton("saved", "Shortlist", savedList.length)}
        </div>

        {/* One utility row for every tab, so the list below never shifts when switching. */}
        <div className="flex min-h-10 min-w-0 shrink-0 items-center gap-2 lg:flex-1">
          {tab === "browse" ? (
            <>
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400" />
                <Input
                  type="search"
                  value={filters.q}
                  onChange={(e) => setFilters((f) => ({ ...f, q: e.target.value }))}
                  placeholder="Search name, city, profession…"
                  maxLength={120}
                  aria-label="Search profiles"
                  className="h-10 rounded-xl bg-white pl-9"
                />
              </div>
              <Button
                variant="outline"
                className="h-10 rounded-xl bg-white px-3"
                onClick={() => setFiltersOpen(true)}
              >
                <SlidersHorizontal />
                Filters
                {filterCount > 0 && (
                  <span className="ml-auto flex size-5 shrink-0 items-center justify-center rounded-full bg-brand-600 text-xs font-bold text-white">
                    {filterCount}
                  </span>
                )}
              </Button>
            </>
          ) : (
            <p className="min-w-0 flex-1 truncate text-sm text-slate-500">
              {tab === "today"
                ? "Suggested for you today"
                : savedList.length === 0
                  ? "Your private shortlist"
                  : `${savedList.length} on your shortlist · only you can see it`}
            </p>
          )}
          <button
            type="button"
            aria-label="How introductions work"
            title="How introductions work"
            onClick={() => setIntroOpen(true)}
            className="flex size-10 shrink-0 items-center justify-center rounded-full text-slate-500 transition-colors hover:bg-slate-200/70 hover:text-slate-800"
          >
            <CircleHelp className="size-5" />
          </button>
        </div>

      </div>

      {tab === "browse" && chips.length > 0 && (
        <div className={cn("no-scrollbar -mx-4 shrink-0 items-center gap-1.5 overflow-x-auto px-4 sm:mx-0 sm:px-0", "flex")}>
          {chips.map((chip) => (
            <button
              key={chip.key}
              type="button"
              onClick={() => setFilters((f) => withoutFilter(f, chip.key))}
              className="flex h-8 shrink-0 items-center gap-1 rounded-full border border-brand-200 bg-brand-50 pr-2 pl-3 text-xs font-medium text-brand-700 hover:bg-brand-100"
              aria-label={`Remove filter: ${chip.label}`}
            >
              {chip.label} <X className="size-3.5" />
            </button>
          ))}
          <button
            type="button"
            onClick={() => setFilters((f) => ({ ...EMPTY_FILTERS, q: f.q }))}
            className="h-8 shrink-0 px-2 text-xs font-medium text-slate-500 hover:text-slate-800"
          >
            Clear all
          </button>
        </div>
      )}

      {body()}

      <ProfileSheet
        profile={detail}
        compatibility={detail ? compatibility(user, detail) : null}
        onClose={() => setDetail(null)}
        onInterested={(profile) => void sendRequest(profile)}
        onPass={tab === "saved" ? undefined : (profile) => void pass(profile)}
        onToggleSave={isSeeker ? (profile) => void toggleSave(profile) : undefined}
        onSaveNote={isSeeker ? (profile, text) => void saveNote(profile, text) : undefined}
        onReport={(profile) => {
          setDetail(null);
          setReporting(profile);
        }}
        onBlock={
          isSeeker
            ? (profile) => {
                setDetail(null);
                setBlocking(profile);
              }
            : undefined
        }
        blockedReason={blockedReason}
        busy={sending !== null}
      />

      <FilterSheet
        open={filtersOpen}
        onOpenChange={setFiltersOpen}
        filters={filters}
        onChange={setFilters}
        resultCount={browse.loading || filters !== debouncedFilters ? null : browse.total}
        showGender={!isSeeker}
      />

      <Dialog open={notice !== null} onOpenChange={(open) => !open && setNotice(null)}>
        <DialogContent className="rounded-3xl">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold">Not just yet</DialogTitle>
            <DialogDescription className="text-sm text-slate-600">{notice}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button onClick={() => setNotice(null)} className="bg-brand-600 text-white hover:bg-brand-700">
              Understood
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={introVisible} onOpenChange={(open) => !open && closeIntro()}>
        <DialogContent className="rounded-3xl sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="font-display text-xl font-semibold">How introductions work</DialogTitle>
            <DialogDescription>
              NikahPath is for marriage, with family involved from the start. Every step is deliberate.
            </DialogDescription>
          </DialogHeader>
          <ol className="space-y-3 text-sm text-slate-700">
            {INTRO_STEPS.map((step, index) => (
              <li key={step.title} className="flex items-start gap-3">
                <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-brand-50 font-display text-sm font-semibold text-brand-800">
                  {index + 1}
                </span>
                <span>
                  <strong className="block text-slate-900">{step.title}</strong>
                  {step.body}
                </span>
              </li>
            ))}
          </ol>
          <p className="text-xs text-slate-500">
            Hiding a profile or adding it to your shortlist is private: nobody is told. You can hold {gate.maxPendingOutgoing}{" "}
            requests and {gate.maxActiveChats} conversations at a time.
          </p>
          <DialogFooter>
            <Button onClick={closeIntro} className="h-9 bg-brand-700 px-4 text-white hover:bg-brand-800">
              Bismillah, let's begin
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {reporting && (
        <ReportDialog
          userId={reporting.id}
          name={reporting.displayName}
          open
          onOpenChange={(open) => !open && setReporting(null)}
          onReported={() => markGone(reporting.id, "reported")}
          onBlocked={() => markGone(reporting.id, "blocked")}
        />
      )}
      {blocking && (
        <BlockDialog
          userId={blocking.id}
          name={blocking.displayName}
          open
          onOpenChange={(open) => !open && setBlocking(null)}
          onBlocked={() => markGone(blocking.id, "blocked")}
        />
      )}
    </div>
  );
}
