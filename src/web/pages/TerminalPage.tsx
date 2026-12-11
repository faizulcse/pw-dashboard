/**
 * Terminal: a zsh session in the project folder, in a macOS sandbox that only
 * lets it use the project, the pw-dashboard app folder and the tool folders a
 * shell and the claude CLI need. The session keeps running while you use other
 * pages; coming back shows it again.
 */
import { FitAddon } from '@xterm/addon-fit';
import { Terminal as XTerm } from '@xterm/xterm';
import '@xterm/xterm/css/xterm.css';
import { FolderLock, RotateCcw, ShieldCheck } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { TerminalInfo } from '../../shared/api';
import { Button, Empty } from '../components/ui';
import { getTerminal, restartTerminal } from '../lib/api';

type Phase = 'connecting' | 'open' | 'exited' | 'closed';

export function TerminalPage() {
  const [info, setInfo] = useState<TerminalInfo | null>(null);
  const [error, setError] = useState<string>();
  const [phase, setPhase] = useState<Phase>('connecting');
  const [generation, setGeneration] = useState(0);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    getTerminal()
      .then(setInfo)
      .catch((e: Error) => setError(e.message));
  }, [generation]);

  useEffect(() => {
    if (!info?.available || !box.current) return;
    const term = new XTerm({
      cursorBlink: true,
      fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
      fontSize: 13,
      scrollback: 5000,
      theme: { background: '#111113', foreground: '#e6e6e6', cursor: '#e6e6e6' },
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(box.current);
    fit.fit();
    setPhase('connecting');
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const q = new URLSearchParams({ token: info.token, cols: String(term.cols), rows: String(term.rows) });
    const ws = new WebSocket(`${proto}://${location.host}/api/terminal/ws?${q}`);
    const send = (msg: unknown) => ws.readyState === WebSocket.OPEN && ws.send(JSON.stringify(msg));
    ws.onmessage = (e) => {
      const msg = JSON.parse(String(e.data)) as { type: string; data?: string; code?: number; message?: string };
      if (msg.type === 'ready') setPhase('open');
      else if (msg.type === 'output' && msg.data) term.write(msg.data);
      else if (msg.type === 'exit') {
        setPhase('exited');
        term.write(`\r\n\x1b[2m[the shell exited with code ${msg.code}: press New shell for a new one]\x1b[0m\r\n`);
      } else if (msg.type === 'error') term.write(`\r\n\x1b[31m${msg.message}\x1b[0m\r\n`);
    };
    ws.onclose = (e) => {
      // 4000: the session was restarted; connect again for the new one.
      if (e.code === 4000) setGeneration((g) => g + 1);
      else setPhase((p) => (p === 'exited' ? p : 'closed'));
    };
    const input = term.onData((data) => send({ type: 'input', data }));
    const resized = new ResizeObserver(() => {
      // Hidden (another tab of Explorer Project is shown): keep the shell's size.
      if (!box.current?.offsetWidth) return;
      fit.fit();
      send({ type: 'resize', cols: term.cols, rows: term.rows });
    });
    resized.observe(box.current);
    term.focus();
    return () => {
      resized.disconnect();
      input.dispose();
      ws.onclose = null;
      ws.close();
      term.dispose();
    };
  }, [info]);

  if (error) return <Empty>Cannot open the terminal: {error}</Empty>;
  if (!info) return <Empty>Opening the terminal…</Empty>;
  if (!info.available) return <Empty>{info.reason}</Empty>;

  const restart = async () => {
    setInfo(await restartTerminal());
  };

  return (
    <div className="flex h-[calc(100vh-13rem)] min-h-[360px] flex-col gap-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-2">
        <span className="inline-flex items-center gap-1.5" title="macOS sandbox: files elsewhere under /Users and /Volumes are refused">
          <ShieldCheck size={14} style={{ color: 'var(--st-passed)' }} /> Sandboxed
        </span>
        {info.folders?.map((f) => (
          <span key={f} className="inline-flex items-center gap-1 font-mono" title="The shell may read and write here">
            <FolderLock size={13} /> {f}
          </span>
        ))}
        <span className="ml-auto" aria-live="polite">
          {phase === 'connecting' ? 'Connecting…' : phase === 'open' ? 'Connected' : phase === 'exited' ? 'Shell exited' : 'Disconnected'}
        </span>
        <Button size="sm" onClick={() => void restart()} title="End this shell and start a new one in the project folder">
          <RotateCcw size={14} /> New shell
        </Button>
      </div>
      <div ref={box} className="min-h-0 flex-1 overflow-hidden rounded-lg border border-line bg-[#111113] p-2" />
      <p className="text-xs text-ink-2">
        A zsh shell in the project. Type <code className="font-mono">claude</code> to use Claude Code here. It can use only the folders above
        and the tool folders it needs (~/.claude, ~/.local, ~/.npm, caches); the rest of your home folder is refused. Your ~/.zshrc is not
        loaded. The shell keeps running while you use other pages.
      </p>
    </div>
  );
}
