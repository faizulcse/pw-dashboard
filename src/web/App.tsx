import {
  Activity,
  FileCheck2,
  History as ReportIcon,
  LoaderCircle,
  FastForward,
  FlaskConical,
  History as HistoryIcon,
  Info,
  LayoutDashboard,
  Loader2,
  ListChecks,
  Moon,
  Pause,
  Power,
  RotateCw,
  Play,
  RotateCcw,
  Settings as SettingsIcon,
  SlidersHorizontal,
  Settings2,
  Smartphone,
  SquareTerminal,
  CircleX,
  ScrollText,
  FolderTree,
  FolderInput,
  Sun,
  TriangleAlert,
  Variable,
  Wrench,
  X,
} from "lucide-react";
import {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { AboutInfo, Discovery, RunMeta, RunRequest } from "../shared/api";
import type { PhoneStatus } from "../shared/otp";
import { SignoffDialog } from "./components/Signoff";
import { RunSettingsPage } from "./pages/RunSettingsPage";
import { PhoneOtpPage } from "./pages/PhoneOtpPage";
import { TerminalPage } from "./pages/TerminalPage";
// Monaco is large: loaded when the page is first opened.
const ProjectExplorerPage = lazy(
  () => import("./explorer/ProjectExplorerPage"),
);
import { RunDialog, StopDialog } from "./components/RunControls";
import { TestDetail } from "./components/TestDetail";
import {
  Button,
  Card,
  CardHeader,
  CopyButton,
  Dialog,
  Empty,
  PhaseBadge,
  Segmented,
  Select,
} from "./components/ui";
import {
  ApiError,
  closeBrowsers,
  getAbout,
  getDiscovery,
  getPhoneStatus,
  getRun,
  refreshDiscovery,
  restartServer,
  getTerminalBusy,
  serverProcess,
  startRun,
  stopRun,
  stopServer,
} from "./lib/api";
import { ControlContext, type Control } from "./lib/control";
import { cn, formatDateTime } from "./lib/format";
import {
  useApplyTheme,
  useBrowsers,
  useHistory,
  useReplayedRun,
  useRunList,
  useServer,
  useSettings,
  useTicker,
} from "./lib/hooks";
import { About } from "./pages/About";
import { Config, RunDetails } from "./pages/Config";
import { Environment } from "./pages/Environment";
import { SignoffPage } from "./pages/SignoffPage";
import { InstallTab, SetupPage } from "./pages/SetupPage";
import { Explorer } from "./pages/Explorer";
import { Failures } from "./pages/Failures";
import { History } from "./pages/History";
import { Live } from "./pages/Live";
import { Overview } from "./pages/Overview";
import { Settings } from "./pages/Settings";
import type { PageId, PageProps } from "./pages/types";

// `under`: a tab of that page, not listed in the sidebar of its own.
const NAV: {
  id: PageId;
  label: string;
  icon: typeof Activity;
  under?: PageId;
}[] = [
  { id: "overview", label: "Overview", icon: LayoutDashboard },
  { id: "live", label: "Live Execution", icon: Activity },
  { id: "explorer", label: "Test Explorer", icon: ListChecks },
  { id: "failures", label: "Failure Analysis", icon: TriangleAlert },
  { id: "history", label: "Execution History", icon: HistoryIcon },
  { id: "signoff", label: "Sign-off report", icon: FileCheck2 },
  { id: "setup", label: "Import Project", icon: FolderInput },
  { id: "code", label: "Explorer Project", icon: FolderTree },
  { id: "phone", label: "Phone OTP", icon: Smartphone },
  { id: "terminal", label: "Terminal", icon: SquareTerminal, under: "code" },
  { id: "environment", label: "Environment", icon: Variable, under: "code" },
  { id: "runsettings", label: "Run configs", icon: Settings2, under: "code" },
  {
    id: "config",
    label: "Playwright config",
    icon: SlidersHorizontal,
    under: "code",
  },
  { id: "rundetails", label: "Run details", icon: ScrollText, under: "code" },
  { id: "install", label: "Setup", icon: Wrench, under: "code" },
  { id: "settings", label: "Settings", icon: SettingsIcon },
  { id: "about", label: "About", icon: Info },
];

const OUTCOME_LABEL: Record<string, string> = {
  running: "running",
  passed: "passed",
  failed: "failed",
  timedout: "timed out",
  interrupted: "interrupted",
  stopped: "stopped",
  killed: "killed",
  crashed: "crashed",
  error: "error",
};

const WAIT_SECONDS = 5;

function readRoute(): { page: PageId; param?: string } {
  const [, page, param] = window.location.hash.split("/");
  const id = NAV.find((n) => n.id === page)?.id ?? "overview";
  return { page: id, param: param ? decodeURIComponent(param) : undefined };
}

/** Remembers that the Phone OTP page was opened, so the sidebar checks the phone from then on. */
const PHONE_USED = "pw-dashboard:phone-used";

/**
 * The phone's state for the sidebar: Active (a phone whose SMS adb can read), Check (a phone that needs
 * attention) or Off. Checked every 15 s while the tab is visible, once the Phone OTP page has been opened
 * (checking starts adb's background service, which people who never use it should not get).
 */
function usePhoneBadge(
  onPage: boolean,
): { label: string; color: string; title: string } | null {
  const [used, setUsed] = useState(
    () => localStorage.getItem(PHONE_USED) === "1",
  );
  const [status, setStatus] = useState<PhoneStatus | null>(null);
  useEffect(() => {
    if (onPage && !used) {
      localStorage.setItem(PHONE_USED, "1");
      setUsed(true);
    }
  }, [onPage, used]);
  useEffect(() => {
    if (!used) return;
    let alive = true;
    const check = () => {
      if (document.hidden) return;
      getPhoneStatus()
        .then((s) => alive && setStatus(s))
        .catch(
          () =>
            alive &&
            setStatus({ error: "The server did not answer", devices: [] }),
        );
    };
    check();
    const t = setInterval(check, 15_000);
    document.addEventListener("visibilitychange", check);
    return () => {
      alive = false;
      clearInterval(t);
      document.removeEventListener("visibilitychange", check);
    };
  }, [used]);
  if (!used || !status) return null;
  const active = status.devices.find(
    (d) => d.state === "device" && d.sms === "ok",
  );
  if (active) {
    const name =
      [active.manufacturer, active.model].filter(Boolean).join(" ") ||
      active.serial;
    return {
      label: "Active",
      color: "var(--st-passed)",
      title: `${name} is connected and its SMS inbox is readable`,
    };
  }
  const other = status.devices[0];
  if (other) {
    const why =
      other.state === "unauthorized"
        ? "accept the USB debugging prompt on the phone"
        : other.state !== "device"
          ? `the phone is ${other.state}`
          : "adb cannot read its SMS inbox";
    return {
      label: "Check",
      color: "var(--st-flaky)",
      title: `A phone is connected, but ${why}`,
    };
  }
  return {
    label: "Off",
    color: "var(--ink-3)",
    title: status.error ?? "No phone connected",
  };
}

export function App() {
  const [settings, updateSettings] = useSettings();
  const theme = useApplyTheme(settings.theme);
  const [route, setRoute] = useState(readRoute);
  const phone = usePhoneBadge(route.page === "phone");
  const [testId, setTestId] = useState<string>();
  const server = useServer();
  const {
    runs: listed,
    project: runsProject,
    error: runsError,
  } = useRunList(server.runsVersion);
  const [selected, setSelected] = useState<string | undefined>(
    () => new URLSearchParams(window.location.search).get("run") ?? undefined,
  );
  const [discovery, setDiscovery] = useState<Discovery>();
  const [toast, setToast] = useState<string>();
  const [about, setAbout] = useState<{ info?: AboutInfo; error?: string }>({});
  // Read again when the connection comes back (a restarted server) or the project changes.
  const aboutKey = `${server.connection}|${server.status?.project.dir ?? ""}`;
  useEffect(() => {
    if (!aboutKey.startsWith("open|")) return;
    let alive = true;
    getAbout()
      .then((info) => alive && setAbout({ info }))
      .catch(
        (e: Error) => alive && setAbout((a) => ({ ...a, error: e.message })),
      );
    return () => {
      alive = false;
    };
  }, [aboutKey]);
  const [stopOpen, setStopOpen] = useState(false);
  const [signoffOpen, setSignoffOpen] = useState(false);
  const [stopServerOpen, setStopServerOpen] = useState(false);
  const [serverStopped, setServerStopped] = useState<{
    startCommand: string;
    runKeepsGoing: boolean;
  }>();
  const [restarting, setRestarting] = useState<{
    oldPid: number;
    startCommand: string;
  }>();
  // A command running in the Terminal page, which restarting or stopping the server would end: asked first.
  const [terminalGuard, setTerminalGuard] = useState<{
    action: "restart" | "stop";
    command: string;
  }>();
  const stopNow = async (force = false) => {
    try {
      setServerStopped(await stopServer(force));
    } catch (e) {
      showError(e);
    }
  };
  const restart = useCallback(async (force = false) => {
    if (!force) {
      const busy = await getTerminalBusy();
      if (busy)
        return setTerminalGuard({ action: "restart", command: busy.command });
    }
    try {
      const r = await restartServer(force);
      setRestarting({ oldPid: r.pid, startCommand: r.startCommand });
    } catch (e) {
      // A server started before Restart existed cannot restart itself.
      setToast(
        e instanceof ApiError && e.status === 404
          ? "This server was started from an older build and cannot restart itself. Restart it once from a terminal:\n" +
              "npx pw-dashboard stop\n" +
              "npx pw-dashboard start"
          : e instanceof Error
            ? e.message
            : String(e),
      );
    }
  }, []);
  const [runDialog, setRunDialog] = useState<{
    open: boolean;
    prefill?: RunRequest;
  }>({ open: false });
  const [viewedMeta, setViewedMeta] = useState<RunMeta>();
  // Opened without a run in the address (as the launcher does): wait a few
  // seconds for a run to start before showing the latest report.
  // The run shown by itself (latest report): its final results, not a replay.
  const [autoPicked, setAutoPicked] = useState<string>();
  const [waitLeft, setWaitLeft] = useState<number | null>(() =>
    new URLSearchParams(window.location.search).has("run")
      ? null
      : WAIT_SECONDS,
  );

  useEffect(() => {
    const onHash = () => setRoute(readRoute());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  // Discovery: load once the server has it, again after each refresh.
  const discoveryAt = server.status?.discovery?.at;
  const discoveryError = server.status?.discovery?.error;
  useEffect(() => {
    if (!discoveryAt) return;
    getDiscovery()
      .then(setDiscovery)
      .catch(() => undefined);
  }, [discoveryAt]);

  // Follow the live run: a new run is selected as soon as it starts.
  const liveRunId = server.status?.current?.runId;
  const busy = !!server.status && server.status.phase !== "idle";

  // The countdown runs once the server answered; a run that starts ends it.
  const statusKnown = !!server.status;
  useEffect(() => {
    if (waitLeft === null || !statusKnown) return;
    if (busy || waitLeft <= 0) return setWaitLeft(null);
    const t = setTimeout(
      () => setWaitLeft((w) => (w === null ? null : w - 1)),
      1000,
    );
    return () => clearTimeout(t);
  }, [waitLeft, statusKnown, busy]);
  const waiting = waitLeft !== null;
  const { browsers, refresh: refreshBrowserList } = useBrowsers(busy);
  const leftOver =
    browsers?.filter((b) => b.status === "left-over").length ?? 0;
  const lastLive = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (liveRunId && busy && liveRunId !== lastLive.current) {
      lastLive.current = liveRunId;
      setSelected(liveRunId);
      setTestId(undefined);
    }
  }, [liveRunId, busy]);

  // Another project was opened: start over with its runs and tests.
  const projectDir = server.status?.project.dir;
  const runs = useMemo(
    () => (runsProject && runsProject === projectDir ? listed : []),
    [listed, runsProject, projectDir],
  );
  const lastProject = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!projectDir) return;
    if (lastProject.current && lastProject.current !== projectDir) {
      setSelected(undefined);
      setTestId(undefined);
      setDiscovery(undefined);
      setViewedMeta(undefined);
      lastLive.current = undefined;
      const url = new URL(window.location.href);
      url.searchParams.delete("run");
      window.history.replaceState(null, "", url);
    }
    lastProject.current = projectDir;
  }, [projectDir]);

  // Otherwise default to the newest stored run.
  // (A list of another project, while switching, is not used.)
  const runsReady = !!runsProject && runsProject === projectDir;
  useEffect(() => {
    if (!runsReady || waiting || (selected && selected === liveRunId)) return;
    if (!selected || !runs.some((r) => r.runId === selected)) {
      setAutoPicked(runs[0]?.runId);
      setSelected(runs[0]?.runId);
    }
  }, [runsReady, waiting, selected, runs, liveRunId]);

  useEffect(() => {
    if (!selected) return;
    const url = new URL(window.location.href);
    url.searchParams.set("run", selected);
    window.history.replaceState(null, "", url);
  }, [selected]);

  const current = server.status?.current;
  const viewingLive =
    !!selected && selected === server.liveRunId && !!server.live;
  // Only runs of the current project are loaded (a switch leaves the old id selected for a moment).
  const known =
    !!selected &&
    (selected === current?.runId || runs.some((r) => r.runId === selected));
  const view = useReplayedRun(
    viewingLive || !known ? undefined : selected,
    settings.replaySpeed,
    settings.autoplay && selected !== autoPicked,
  );
  const state = viewingLive ? server.live : view.state;
  const replay = viewingLive ? null : view.replay;

  // Meta of the viewed run (report link, outcome).
  const listedOutcome = runs.find((r) => r.runId === selected)?.outcome;
  useEffect(() => {
    if (!selected || !known) return setViewedMeta(undefined);
    if (current?.runId === selected) return setViewedMeta(current);
    let alive = true;
    getRun(selected)
      .then((m) => alive && setViewedMeta(m))
      .catch(() => alive && setViewedMeta(undefined));
    return () => {
      alive = false;
    };
  }, [selected, known, listedOutcome, current]);

  const clock = useCallback(() => replay?.clock() ?? Date.now(), [replay]);
  const ticking = viewingLive ? state?.phase === "running" : !!replay?.playing;
  const ticked = useTicker(ticking, clock);
  // The ticker can lag the newest event by one tick; never show time before it.
  const now = Math.max(ticked, state?.lastEventTs ?? 0);
  const { entries, loading: historyLoading } = useHistory(
    runs,
    route.page === "history",
  );
  const selectedTest = state && testId ? state.tests[testId] : undefined;

  const go = useCallback((page: PageId, param?: string) => {
    window.location.hash = `/${page}${param ? `/${encodeURIComponent(param)}` : ""}`;
  }, []);

  const showError = useCallback((e: unknown) => {
    setToast(
      e instanceof ApiError || e instanceof Error ? e.message : String(e),
    );
  }, []);

  const control: Control = useMemo(
    () => ({
      connection: server.connection,
      status: server.status,
      discovery,
      discoveryError,
      busy,
      viewedMeta,
      viewingLive,
      log: server.log,
      start: async (request) => {
        try {
          const meta = await startRun({
            stopGraceSeconds: settings.stopGraceSeconds,
            ...request,
          });
          lastLive.current = meta.runId;
          setWaitLeft(null);
          setSelected(meta.runId);
          setTestId(undefined);
          setToast(undefined);
          return true;
        } catch (e) {
          showError(e);
          return false;
        }
      },
      requestStop: () => setStopOpen(true),
      openRunDialog: (prefill) => setRunDialog({ open: true, prefill }),
      browsers,
      refreshBrowsers: refreshBrowserList,
      closeBrowsers: async (list) => {
        try {
          await closeBrowsers(list);
        } catch (e) {
          showError(e);
        }
        await refreshBrowserList();
        // SIGKILL follows after 3 s for a browser that ignores SIGTERM.
        setTimeout(() => void refreshBrowserList(), 3500);
      },
      refreshDiscovery: async () => {
        try {
          setDiscovery(await refreshDiscovery());
        } catch (e) {
          showError(e);
        }
      },
    }),
    [
      server.connection,
      server.status,
      server.log,
      discovery,
      discoveryError,
      busy,
      viewedMeta,
      viewingLive,
      settings.stopGraceSeconds,
      showError,
      browsers,
      refreshBrowserList,
    ],
  );

  const runOptions = useMemo(
    () =>
      runs.map((r) => ({
        value: r.runId,
        label: `${r.runId.replace(/^run-/, "")} · ${formatDateTime(r.startedAt)} · ${OUTCOME_LABEL[r.outcome] ?? r.outcome}`,
      })),
    [runs],
  );

  const routed = NAV.find((n) => n.id === route.page)!;
  // A tab (Terminal, Environment) shows as its page (Explorer Project).
  const page = routed.under ? NAV.find((n) => n.id === routed.under)! : routed;
  const workspace = page.id === "code";
  // Pages about the project rather than one run: no run badge, picker or replay in the header.
  const runHeader =
    route.page !== "signoff" &&
    !workspace &&
    route.page !== "phone" &&
    route.page !== "setup" &&
    route.page !== "about";
  const props =
    state && selected
      ? {
          state,
          runId: selected,
          now,
          openTest: setTestId,
          go,
          param: route.param,
        }
      : null;
  const grace = current?.request.stopGraceSeconds ?? settings.stopGraceSeconds;

  const connectionLabel =
    server.connection === "open"
      ? busy
        ? "Connected · run in progress"
        : "Connected"
      : server.connection === "reconnecting"
        ? "Reconnecting… nothing is lost"
        : "Connecting…";

  return (
    <ControlContext.Provider value={control}>
      <div className="flex h-full">
        <aside className="hidden w-56 shrink-0 flex-col border-r border-line bg-surface md:flex">
          <div className="flex items-center gap-2 px-4 py-4">
            <FlaskConical size={20} className="text-accent" />
            <div className="min-w-0">
              <div className="text-sm font-semibold">Playwright Dashboard</div>
              <a
                href="#/setup"
                className="block truncate text-[11px] text-ink-2 hover:text-ink hover:underline"
                title={`${server.status?.project.dir ?? ""}\nChange the project on the Import Project page`}
              >
                {server.status?.project.name ?? "pw-dashboard"}
              </a>
            </div>
          </div>
          <nav className="flex-1 space-y-0.5 px-2" aria-label="Sections">
            {(() => {
              const entry = (n: (typeof NAV)[number], grouped: boolean) => (
                <a
                  key={n.id}
                  href={`#/${n.id}`}
                  aria-current={page.id === n.id ? "page" : undefined}
                  className={cn(
                    "flex items-center gap-2.5 rounded-md px-2.5 py-2 text-sm",
                    // In the grey run group, white marks the current entry; elsewhere, grey does.
                    page.id === n.id
                      ? cn(
                          "font-medium text-ink",
                          grouped ? "bg-surface shadow-sm" : "bg-surface-2",
                        )
                      : cn(
                          "text-ink-2 hover:text-ink",
                          grouped ? "hover:bg-surface" : "hover:bg-surface-2",
                        ),
                  )}
                >
                  <n.icon size={16} />
                  {n.label}
                  {n.id === "phone" && phone && (
                    <span
                      className="ml-auto inline-flex items-center gap-1 text-[11px] font-normal text-ink-2"
                      title={phone.title}
                      aria-label={`Phone: ${phone.label}. ${phone.title}`}
                    >
                      <span
                        className="size-2 rounded-full"
                        style={{ background: phone.color }}
                      />
                      {phone.label}
                    </span>
                  )}
                  {n.id === "failures" &&
                    state &&
                    state.counts.failed + state.counts.timedOut > 0 && (
                      <span className="ml-auto rounded-full bg-surface-2 px-1.5 text-[11px] text-ink tabular">
                        {state.counts.failed + state.counts.timedOut}
                      </span>
                    )}
                </a>
              );
              const listed = NAV.filter((n) => !n.under);
              // The pages about the current run, from Overview to the Sign-off report, are grouped.
              const runGroup = listed.slice(
                0,
                listed.findIndex((n) => n.id === "signoff") + 1,
              );
              return (
                <>
                  <div className="mb-2 space-y-0.5 rounded-lg border border-line bg-page p-1">
                    {runGroup.map((n) => entry(n, true))}
                  </div>
                  {listed.slice(runGroup.length).map((n) => entry(n, false))}
                </>
              );
            })()}
          </nav>
          <div
            className="space-y-1 border-t border-line p-4 text-[11px] text-ink-2"
            role="status"
          >
            <div className="flex items-center gap-1.5">
              {server.connection === "open" && busy ? (
                <Loader2
                  size={12}
                  className="shrink-0 animate-spin"
                  style={{ color: "var(--st-running)" }}
                  aria-hidden
                />
              ) : (
                <span
                  className={cn(
                    "size-2 rounded-full",
                    server.connection !== "open" && "pulse",
                  )}
                  style={{
                    background:
                      server.connection === "open"
                        ? "var(--st-passed)"
                        : "var(--st-flaky)",
                  }}
                />
              )}
              {connectionLabel}
            </div>
            {server.status && (
              <div>Playwright {server.status.project.playwrightVersion}</div>
            )}
            <a
              href="#/about"
              className="block hover:text-ink hover:underline"
              title="Version and server details"
            >
              {about.info
                ? `${about.info.name} v${about.info.version}`
                : "About pw-dashboard"}
            </a>
            <div className="mt-2 flex flex-wrap gap-1.5">
              <button
                onClick={() => void restart()}
                disabled={server.connection !== "open" || !!restarting}
                title="Restart the dashboard server (a run in progress keeps going)"
                className="inline-flex items-center gap-1.5 rounded-md border border-line px-2 py-1 text-[11px] font-medium text-ink-2 hover:text-ink disabled:opacity-45"
              >
                <RotateCw size={12} /> Restart
              </button>
              <button
                onClick={() => setStopServerOpen(true)}
                disabled={server.connection !== "open"}
                className="inline-flex items-center gap-1.5 rounded-md border border-line px-2 py-1 text-[11px] font-medium text-ink-2 hover:text-ink disabled:opacity-45"
              >
                <Power size={12} /> Stop server
              </button>
            </div>
          </div>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="flex flex-wrap items-center gap-3 border-b border-line bg-surface px-5 py-3">
            <div className="mr-auto min-w-0">
              <div className="flex items-center gap-3">
                <h1 className="text-lg font-semibold">{page.label}</h1>
                {runHeader && state && <PhaseBadge phase={state.phase} />}
              </div>
              {runHeader && state && (
                <div className="mt-0.5 font-mono text-xs text-ink-2">
                  Execution ID: {state.runId}
                </div>
              )}
            </div>

            {runHeader && runs.length > 0 && (
              <Select
                label="Run"
                value={selected ?? ""}
                onChange={(v) => {
                  setSelected(v);
                  setTestId(undefined);
                }}
                options={runOptions}
                className="w-96"
              />
            )}

            {viewingLive && state?.phase === "running" && (
              <span className="inline-flex items-center gap-2 rounded-lg border border-line bg-surface-2 px-3 py-2 text-xs font-medium">
                <span
                  className="pulse size-2 rounded-full"
                  style={{ background: "var(--st-running)" }}
                />
                Live
              </span>
            )}

            {runHeader && replay && (
              <div className="flex items-center gap-1.5 rounded-lg border border-line bg-surface-2 px-1.5 py-1">
                <button
                  onClick={replay.playing ? replay.pause : replay.play}
                  className="rounded p-1 text-ink hover:bg-surface"
                  aria-label={
                    replay.playing ? "Pause replay" : "Replay this run"
                  }
                >
                  {replay.playing ? <Pause size={15} /> : <Play size={15} />}
                </button>
                <button
                  onClick={replay.restart}
                  className="rounded p-1 text-ink hover:bg-surface"
                  aria-label="Replay from the start"
                >
                  <RotateCcw size={15} />
                </button>
                <button
                  onClick={replay.finish}
                  className="rounded p-1 text-ink hover:bg-surface"
                  aria-label="Skip to the end"
                >
                  <FastForward size={15} />
                </button>
                <Segmented<number>
                  label="Replay speed"
                  value={replay.speed}
                  onChange={(s) => {
                    replay.setSpeed(s);
                    updateSettings({ replaySpeed: s });
                  }}
                  options={[1, 2, 5, 20].map((s) => ({
                    value: s,
                    label: `${s}×`,
                  }))}
                />
              </div>
            )}

            {runHeader && state && selected && (
              <button
                onClick={() => setSignoffOpen(true)}
                disabled={busy && selected === current?.runId}
                title={
                  busy && selected === current?.runId
                    ? "Available when the run has finished"
                    : "Go / no-go sign-off report (PDF) for this run"
                }
                className="inline-flex h-9 items-center gap-1.5 rounded-md border border-line px-3 text-sm font-medium text-ink hover:bg-surface-2 disabled:opacity-45"
              >
                <FileCheck2 size={15} /> Sign-off
              </button>
            )}

            <button
              onClick={() =>
                updateSettings({ theme: theme === "dark" ? "light" : "dark" })
              }
              className="rounded-md border border-line p-2 text-ink-2 hover:text-ink"
              aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} theme`}
            >
              {theme === "dark" ? <Sun size={15} /> : <Moon size={15} />}
            </button>
          </header>

          {toast && (
            <div
              role="alert"
              className="flex items-start gap-3 border-b border-line bg-[color:var(--st-failed)]/10 px-5 py-2.5 text-sm"
            >
              <TriangleAlert
                size={16}
                className="mt-0.5 shrink-0"
                style={{ color: "var(--st-failed)" }}
              />
              <pre className="flex-1 font-sans whitespace-pre-wrap">
                {toast}
              </pre>
              <button
                onClick={() => setToast(undefined)}
                aria-label="Dismiss"
                className="text-ink-2 hover:text-ink"
              >
                <X size={16} />
              </button>
            </div>
          )}

          {!waiting &&
            state &&
            selected &&
            ![
              "settings",
              "environment",
              "terminal",
              "code",
              "install",
              "runsettings",
              "config",
              "rundetails",
              "phone",
              "setup",
              "signoff",
              "history",
              "about",
            ].includes(route.page) &&
            // Closed by its × (Settings turns it back on); still shown live, or when another run is live.
            (settings.showReportBanner ||
              (viewingLive && busy) ||
              (busy && selected !== current?.runId)) && (
              <ModeBanner
                live={viewingLive && busy}
                startedAt={state.startTime}
                outcome={
                  OUTCOME_LABEL[viewedMeta?.outcome ?? listedOutcome ?? ""] ??
                  undefined
                }
                otherRunLive={busy && selected !== current?.runId}
                onWatchLive={() => current && setSelected(current.runId)}
                onClose={() => updateSettings({ showReportBanner: false })}
              />
            )}

          {leftOver > 0 && (
            <div
              role="status"
              className="flex flex-wrap items-center gap-2 border-b border-line px-5 py-2 text-sm"
              style={{
                background:
                  "color-mix(in srgb, var(--st-flaky) 12%, transparent)",
              }}
            >
              <TriangleAlert size={15} style={{ color: "var(--st-flaky)" }} />
              <span>
                {leftOver === 1 ? "A browser is" : `${leftOver} browsers are`}{" "}
                still running after the test run ended.
              </span>
              <button
                className="font-medium text-accent-ink hover:underline"
                onClick={() => {
                  go("live");
                  setTimeout(
                    () =>
                      document
                        .getElementById("pwm-browsers")
                        ?.scrollIntoView({ behavior: "smooth" }),
                    150,
                  );
                }}
              >
                Show browser sessions
              </button>
            </div>
          )}

          {viewedMeta &&
            (viewedMeta.outcome === "error" ||
              viewedMeta.outcome === "crashed") &&
            viewedMeta.message &&
            // Explorer Project's run tabs show it in their own notice.
            !workspace && (
              <div
                role="alert"
                className="border-b border-line bg-surface-2 px-5 py-2.5 text-sm"
              >
                <strong className="font-semibold">
                  {viewedMeta.outcome === "error"
                    ? "The run did not start:"
                    : "The runner crashed:"}
                </strong>
                <pre className="mt-1 max-h-40 overflow-auto text-xs whitespace-pre-wrap text-ink-2">
                  {viewedMeta.message}
                </pre>
              </div>
            )}

          {/* relative: absolutely positioned content (sr-only labels, tooltips) stays inside this scroll area;
              without it, it is placed against the page, which then scrolls as a whole, sidebar included. */}
          <main className="relative flex-1 overflow-y-auto p-5">
            {route.page === "settings" ? (
              <Settings settings={settings} update={updateSettings} />
            ) : route.page === "about" ? (
              <About about={about.info} error={about.error} />
            ) : route.page === "phone" ? (
              <PhoneOtpPage />
            ) : workspace ? (
              <Workspace
                tab={route.page}
                projectDir={server.status?.project.dir}
                run={props}
                runPicker={
                  runs.length > 0 ? (
                    <select
                      value={selected ?? ""}
                      onChange={(e) => {
                        setSelected(e.target.value);
                        setTestId(undefined);
                      }}
                      aria-label="Run"
                      className="h-7 max-w-full rounded-md border border-line bg-surface px-2 font-mono text-xs text-ink"
                    >
                      {runOptions.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  ) : undefined
                }
                runWaiting={
                  waiting && !selected ? (
                    <Waiting
                      seconds={waitLeft ?? 0}
                      hasRuns={runs.length > 0}
                      onSkip={() => setWaitLeft(null)}
                    />
                  ) : undefined
                }
                runFailed={
                  viewedMeta?.outcome === "error" && !state
                    ? (viewedMeta.message ??
                      "the runner stopped before any test started")
                    : undefined
                }
                runNote={
                  busy && selected === current?.runId
                    ? "Starting Playwright…"
                    : runs.length
                      ? "Loading run…"
                      : undefined
                }
              />
            ) : route.page === "setup" ? (
              <SetupPage />
            ) : route.page === "signoff" ? (
              <SignoffPage
                runs={runs}
                runningId={busy ? current?.runId : undefined}
                onOpenRun={(id) => {
                  setSelected(id);
                  go("overview");
                }}
              />
            ) : route.page === "history" ? (
              <History
                entries={entries}
                loading={historyLoading}
                currentRunId={selected}
                onOpen={(r) => {
                  setSelected(r);
                  go("overview");
                }}
              />
            ) : runsError && !server.status ? (
              <Empty>Cannot reach the pw-dashboard server: {runsError}</Empty>
            ) : waiting && !selected ? (
              <Waiting
                seconds={waitLeft ?? 0}
                hasRuns={runs.length > 0}
                onSkip={() => setWaitLeft(null)}
              />
            ) : !selected && !runs.length ? (
              <Empty>
                <p className="text-base font-medium text-ink">
                  No test execution history found
                </p>
                <p className="mt-1">
                  {server.status?.project.name ?? "This project"} has no
                  recorded runs yet. Run your tests from here: choose test
                  files, browsers (projects), tags, the environment (local,
                  test, staging…), headed or headless, workers and retries. The
                  dashboard switches to live monitoring as soon as the run
                  starts.
                </p>
                {/* One choice of two: everything now, or pick what to run (no Run failed / Stop: there is no run yet). */}
                <div className="mt-6 flex justify-center gap-2">
                  <Button
                    variant="default"
                    disabled={busy || !discovery}
                    onClick={() => void control.start({})}
                  >
                    <Play size={14} /> Run all tests
                  </Button>
                  <Button
                    disabled={busy || !discovery}
                    onClick={() => control.openRunDialog()}
                  >
                    <SlidersHorizontal size={14} /> Choose tests…
                  </Button>
                </div>
                {discoveryError ? (
                  <div
                    role="alert"
                    className="mx-auto mt-4 max-w-2xl space-y-2"
                  >
                    <p
                      className="text-xs whitespace-pre-wrap"
                      style={{ color: "var(--st-failed)" }}
                    >
                      The tests cannot be listed:{" "}
                      {discoveryError.split("\n")[0]}
                    </p>
                    <Button onClick={() => go("install")}>
                      <Wrench size={14} /> Set up project
                    </Button>
                  </div>
                ) : (
                  !discovery && (
                    <p className="mt-3 text-xs">Finding the project's tests…</p>
                  )
                )}
              </Empty>
            ) : viewedMeta?.outcome === "error" && !state ? (
              <Empty>
                This run stopped before any test started. The reason is shown
                above.
              </Empty>
            ) : view.error && !viewingLive ? (
              <Empty>
                Could not load {selected}: {view.error}
              </Empty>
            ) : !props ? (
              <Empty>
                {busy && selected === current?.runId
                  ? "Starting Playwright…"
                  : "Loading run…"}
              </Empty>
            ) : route.page === "overview" ? (
              <Overview {...props} />
            ) : route.page === "live" ? (
              <Live {...props} />
            ) : route.page === "explorer" ? (
              <Explorer {...props} />
            ) : (
              <Failures {...props} />
            )}
          </main>
        </div>

        {selectedTest && state && selected && (
          <>
            <div
              className="fixed inset-0 z-30 bg-black/20"
              onClick={() => setTestId(undefined)}
              aria-hidden
            />
            <TestDetail
              run={state}
              runId={selected}
              test={selectedTest}
              now={now}
              onClose={() => setTestId(undefined)}
            />
          </>
        )}

        <StopDialog
          open={stopOpen}
          onClose={() => setStopOpen(false)}
          graceSeconds={grace}
          running={server.live?.counts.running ?? 0}
          onConfirm={() => void stopRun(grace).catch(showError)}
        />
        {selected && !(busy && selected === current?.runId) && (
          <SignoffDialog
            open={signoffOpen}
            onClose={() => setSignoffOpen(false)}
            runId={selected}
          />
        )}
        <Dialog
          open={stopServerOpen}
          onClose={() => setStopServerOpen(false)}
          title="Stop the dashboard server?"
          footer={
            <>
              <Button onClick={() => setStopServerOpen(false)}>
                Keep running
              </Button>
              <Button
                variant="danger"
                onClick={async () => {
                  setStopServerOpen(false);
                  const busy = await getTerminalBusy();
                  if (busy)
                    setTerminalGuard({ action: "stop", command: busy.command });
                  else void stopNow();
                }}
              >
                <Power size={14} /> Stop server
              </Button>
            </>
          }
        >
          <p>
            The dashboard closes in every open tab. Your runs, settings and
            sign-offs are kept.
          </p>
          {busy && (
            <p className="mt-2">
              The test run in progress keeps running; the dashboard picks it up
              again when you start the server.
            </p>
          )}
        </Dialog>
        <Dialog
          open={!!terminalGuard}
          onClose={() => setTerminalGuard(undefined)}
          title="A command is running in the Terminal"
          footer={
            <>
              <Button onClick={() => setTerminalGuard(undefined)}>
                Cancel
              </Button>
              <Button
                variant="danger"
                onClick={() => {
                  const g = terminalGuard;
                  setTerminalGuard(undefined);
                  if (g?.action === "restart") void restart(true);
                  else void stopNow(true);
                }}
              >
                {terminalGuard?.action === "restart" ? (
                  <RotateCw size={14} />
                ) : (
                  <Power size={14} />
                )}
                {terminalGuard?.action === "restart"
                  ? "Restart anyway"
                  : "Stop anyway"}
              </Button>
            </>
          }
        >
          <p>
            <code className="font-mono text-sm break-all">
              {terminalGuard?.command}
            </code>
          </p>
          <p className="mt-2">
            {terminalGuard?.action === "restart" ? "Restarting" : "Stopping"}{" "}
            the server ends the Terminal's shell and this command with it. Wait
            for it to finish, or stop it with Ctrl+C in the Terminal first.
          </p>
        </Dialog>
        {serverStopped && <ServerStopped {...serverStopped} />}
        {restarting && <Restarting {...restarting} />}
        <RunDialog
          open={runDialog.open}
          prefill={runDialog.prefill}
          settings={settings}
          onClose={() => setRunDialog({ open: false })}
        />
      </div>
    </ControlContext.Provider>
  );
}

/** Shown over everything once the server was stopped from the dashboard. */
function ServerStopped({
  startCommand,
  runKeepsGoing,
}: {
  startCommand: string;
  runKeepsGoing: boolean;
}) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-surface-2 p-6"
      role="alertdialog"
      aria-labelledby="pwm-stopped"
    >
      <div className="w-full max-w-2xl rounded-xl border border-line bg-surface p-6 shadow-sm">
        <div className="flex items-center gap-2">
          <Power size={18} className="text-ink-2" />
          <h2 id="pwm-stopped" className="text-lg font-semibold">
            Dashboard server stopped
          </h2>
        </div>
        <p className="mt-2 text-sm text-ink-2">
          {runKeepsGoing
            ? "The test run that was in progress keeps running. Start the server again to follow it; "
            : "Your runs, settings and sign-offs are kept. "}
          To start it again, run this in a terminal, then reload this page:
        </p>
        <div className="mt-3 flex items-start gap-2">
          <pre className="flex-1 overflow-x-auto rounded-md bg-surface-2 px-3 py-2 font-mono text-xs whitespace-pre-wrap break-all text-ink">
            {startCommand}
          </pre>
          <CopyButton text={startCommand} />
        </div>
        <div className="mt-4 flex justify-end">
          <Button onClick={() => window.location.reload()}>Reload</Button>
        </div>
      </div>
    </div>
  );
}

/** The few seconds after opening the dashboard, waiting for a run to start. */
function Waiting({
  seconds,
  hasRuns,
  onSkip,
}: {
  seconds: number;
  hasRuns: boolean;
  onSkip: () => void;
}) {
  return (
    <div
      className="mx-auto mt-16 max-w-lg rounded-xl border border-line bg-surface p-6 text-center"
      role="status"
      aria-live="polite"
    >
      <LoaderCircle size={22} className="mx-auto animate-spin text-ink-2" />
      <p className="mt-3 text-sm font-medium">
        No active Playwright test execution detected.
      </p>
      <p className="mt-1 text-sm text-ink-2">Checking for a new test run…</p>
      <p className="mt-4 font-mono text-3xl font-semibold tabular-nums">
        {seconds}
      </p>
      <p className="mt-1 text-xs text-ink-2">
        {hasRuns
          ? `Showing the most recent report in ${seconds} s.`
          : `No runs recorded yet; the Run Tests options follow in ${seconds} s.`}
      </p>
      <div className="mt-4">
        <Button onClick={onSkip}>
          {hasRuns ? "Show the latest report now" : "Continue now"}
        </Button>
      </div>
    </div>
  );
}

/** Says whether the page shows a run as it happens or a stored report. */
function ModeBanner({
  live,
  startedAt,
  outcome,
  otherRunLive,
  onWatchLive,
  onClose,
}: {
  live: boolean;
  startedAt?: number;
  outcome?: string;
  otherRunLive: boolean;
  onWatchLive: () => void;
  /** Hides the report banner (not the live one). */
  onClose: () => void;
}) {
  if (live) {
    return (
      <div
        className="flex items-center gap-2 border-b border-line px-5 py-2 text-sm"
        style={{
          background: "color-mix(in srgb, var(--st-running) 10%, transparent)",
        }}
      >
        <span
          className="pulse size-2 rounded-full"
          style={{ background: "var(--st-running)" }}
        />
        <strong className="font-semibold">Live monitoring</strong>
        <span className="text-ink-2">Results update as the tests run.</span>
      </div>
    );
  }
  // The run's result colour, so a recorded run reads at a glance (and never looks like the blue live banner).
  const tone = !outcome
    ? "var(--st-skipped)"
    : outcome === "passed"
      ? "var(--st-passed)"
      : ["failed", "timed out", "crashed"].includes(outcome)
        ? "var(--st-failed)"
        : outcome === "running"
          ? "var(--st-running)"
          : "var(--st-interrupted)";
  return (
    <div
      role="status"
      className="flex flex-wrap items-center gap-2.5 border-b border-l-4 border-b-line px-5 py-2.5 text-sm"
      style={{
        borderLeftColor: tone,
        background: `color-mix(in srgb, ${tone} 9%, var(--surface))`,
      }}
    >
      <span className="inline-flex items-center gap-1.5 rounded-md bg-ink px-2 py-0.5 text-xs font-semibold tracking-wide text-surface uppercase">
        <ReportIcon size={13} /> Report
      </span>
      <span>
        Execution of{" "}
        <strong className="font-semibold">
          {startedAt ? formatDateTime(startedAt) : "–"}
        </strong>
      </span>
      {outcome && (
        <span
          className="inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-semibold"
          style={{
            color: tone,
            background: `color-mix(in srgb, ${tone} 16%, transparent)`,
          }}
        >
          <span
            className="size-1.5 rounded-full"
            style={{ background: tone }}
          />
          {outcome}
        </span>
      )}
      <span className="text-ink-2">Not live: this is a recorded run.</span>
      {otherRunLive && (
        <button
          onClick={onWatchLive}
          className="ml-auto inline-flex items-center gap-1.5 text-sm font-medium text-accent-ink hover:underline"
        >
          <span
            className="pulse size-2 rounded-full"
            style={{ background: "var(--st-running)" }}
          />{" "}
          A run is in progress: watch it live
        </button>
      )}
      <button
        type="button"
        onClick={onClose}
        className={cn(
          "rounded p-1 text-ink-2 hover:bg-surface-2 hover:text-ink",
          !otherRunLive && "ml-auto",
        )}
        aria-label="Close the report banner"
        title="Close (turn it back on in Settings)"
      >
        <X size={15} />
      </button>
    </div>
  );
}

/** Waits for the restarted server (a new pid answering), then reloads the page. */
function Restarting({
  oldPid,
  startCommand,
}: {
  oldPid: number;
  startCommand: string;
}) {
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const until = Date.now() + 30_000;
    let t: ReturnType<typeof setTimeout>;
    const check = async () => {
      const p = await serverProcess();
      if (p && p.pid !== oldPid) return window.location.reload();
      if (Date.now() > until) return setFailed(true);
      t = setTimeout(() => void check(), 500);
    };
    t = setTimeout(() => void check(), 600);
    return () => clearTimeout(t);
  }, [oldPid]);
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-surface-2/90 p-6"
      role="alertdialog"
      aria-labelledby="pwm-restarting"
    >
      <div className="w-full max-w-2xl rounded-xl border border-line bg-surface p-6 shadow-sm">
        <div className="flex items-center gap-2">
          {failed ? (
            <TriangleAlert size={18} style={{ color: "var(--st-failed)" }} />
          ) : (
            <LoaderCircle size={18} className="animate-spin text-ink-2" />
          )}
          <h2 id="pwm-restarting" className="text-lg font-semibold">
            {failed
              ? "The server did not come back"
              : "Restarting the dashboard server…"}
          </h2>
        </div>
        {failed ? (
          <>
            <p className="mt-2 text-sm text-ink-2">
              No new server answered within 30 seconds. Its log is in the
              pw-dashboard data folder (server-&lt;port&gt;.log). Start it from
              a terminal:
            </p>
            <div className="mt-3 flex items-start gap-2">
              <pre className="flex-1 overflow-x-auto rounded-md bg-surface-2 px-3 py-2 font-mono text-xs whitespace-pre-wrap break-all text-ink">
                {startCommand}
              </pre>
              <CopyButton text={startCommand} />
            </div>
            <div className="mt-4 flex justify-end">
              <Button onClick={() => window.location.reload()}>Reload</Button>
            </div>
          </>
        ) : (
          <p className="mt-2 text-sm text-ink-2">
            The page reloads as soon as the new server answers.
          </p>
        )}
      </div>
    </div>
  );
}

const WORKSPACE_TABS = [
  "code",
  "install",
  "environment",
  "runsettings",
  "config",
  "rundetails",
  "terminal",
] as const;

/**
 * Explorer Project: the project's files, setup, environment, run configs, Playwright config
 * and terminal as tabs. The editor, the run configs and the terminal stay mounted once
 * opened, so switching tabs keeps open files, unsaved config edits and the shell's screen.
 */
function Workspace({
  tab,
  projectDir,
  run,
  runPicker,
  runWaiting,
  runFailed,
  runNote,
}: {
  tab: PageId;
  projectDir?: string;
  run: PageProps | null;
  runPicker?: ReactNode;
  /** The wait for a run to start, while the page was just opened. */
  runWaiting?: ReactNode;
  /** The chosen run never started (it has no config): why. */
  runFailed?: string;
  runNote?: string;
}) {
  const [opened, setOpened] = useState<Set<PageId>>(() => new Set([tab]));
  useEffect(
    () => setOpened((s) => (s.has(tab) ? s : new Set([...s, tab]))),
    [tab],
  );
  const label: Record<string, string> = Object.fromEntries(
    NAV.map((n) => [n.id, n.label]),
  );
  label.code = "Project";
  return (
    <div className="space-y-3">
      <div
        className="flex gap-1 border-b border-line"
        role="tablist"
        aria-label="Explorer Project"
      >
        {WORKSPACE_TABS.map((id) => {
          const Icon = NAV.find((n) => n.id === id)!.icon;
          return (
            <a
              key={id}
              href={`#/${id}`}
              role="tab"
              aria-selected={tab === id}
              className={cn(
                "-mb-px flex items-center gap-1.5 border-b-2 px-3 py-2 text-sm",
                tab === id
                  ? "border-[color:var(--accent)] font-medium text-ink"
                  : "border-transparent text-ink-2 hover:text-ink",
              )}
            >
              <Icon size={15} /> {label[id]}
            </a>
          );
        })}
      </div>
      {opened.has("code") && (
        <div hidden={tab !== "code"}>
          <Suspense fallback={<Empty>Opening the editor…</Empty>}>
            <ProjectExplorerPage />
          </Suspense>
        </div>
      )}
      {opened.has("terminal") && (
        <div hidden={tab !== "terminal"}>
          <TerminalPage />
        </div>
      )}
      {tab === "environment" && <Environment projectDir={projectDir} />}
      {tab === "install" && <InstallTab />}
      {opened.has("runsettings") && (
        <div hidden={tab !== "runsettings"}>
          <RunSettingsPage embedded />
        </div>
      )}
      {(tab === "config" || tab === "rundetails") &&
        (run ? (
          tab === "config" ? (
            <Config {...run} runPicker={runPicker} />
          ) : (
            <RunDetails {...run} runPicker={runPicker} />
          )
        ) : (
          (runWaiting ??
          (runFailed !== undefined ? (
            <Card className="max-w-3xl">
              <CardHeader
                title={tab === "config" ? "Projects" : "Run configuration"}
                subtitle={
                  <span className="inline-flex flex-wrap items-center gap-1.5">
                    Run {runPicker}
                  </span>
                }
              />
              <div className="px-4 pb-4">
                <div className="flex items-start gap-2.5 rounded-md border border-line bg-surface-2 p-3">
                  <CircleX
                    size={16}
                    className="mt-0.5 shrink-0"
                    style={{ color: "var(--st-failed)" }}
                  />
                  <div className="min-w-0 space-y-1">
                    <p className="text-sm font-medium text-ink">
                      This run did not start, so it has no config to show.
                    </p>
                    <pre className="max-h-32 overflow-auto font-mono text-xs whitespace-pre-wrap text-ink-2">
                      {runFailed}
                    </pre>
                    <p className="text-xs text-ink-2">
                      Choose another run above.
                    </p>
                  </div>
                </div>
              </div>
            </Card>
          ) : (
            <Empty>
              {runNote ??
                "No runs in this project yet. This shows after the project's first run."}
            </Empty>
          )))
        ))}
    </div>
  );
}
