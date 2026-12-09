import { Download, ExternalLink, FileText, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { AttachmentRef } from '../../shared/events';
import type { AttemptState, RunState, StepState, TestState } from '../../shared/run-state';
import { artifactUrl } from '../lib/api';
import { cn, formatDuration, formatTime } from '../lib/format';
import { Badge, Button, CopyButton, StatusBadge } from './ui';

function attemptLabel(a: AttemptState): string {
  return a.retry === 0 ? 'Attempt 1' : `Retry ${a.retry}`;
}

function Artifact({ runId, a }: { runId: string; a: AttachmentRef }) {
  const [broken, setBroken] = useState(false);
  if (!a.path) {
    if (a.body) {
      return (
        <figure>
          <figcaption className="mb-1 text-xs text-ink-2">{a.name}</figcaption>
          <pre className="max-h-48 overflow-auto rounded-md bg-surface-2 p-2 text-xs">{a.body}</pre>
        </figure>
      );
    }
    return null;
  }
  const url = artifactUrl(runId, a.path);
  const missing = (
    <p className="rounded-md border border-dashed border-line p-3 text-xs text-ink-2">
      {a.name}: not on disk anymore. A later run of the project replaced its output folder.
    </p>
  );
  if (a.contentType.startsWith('image/')) {
    return broken ? (
      missing
    ) : (
      <figure>
        <figcaption className="mb-1 flex items-center justify-between text-xs text-ink-2">
          {a.name}
          <a href={url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 hover:text-ink">
            Open <ExternalLink size={12} />
          </a>
        </figcaption>
        <img src={url} alt={`${a.name} of the failing test`} onError={() => setBroken(true)} className="w-full rounded-md border border-line" />
      </figure>
    );
  }
  if (a.contentType.startsWith('video/')) {
    return broken ? (
      missing
    ) : (
      <figure>
        <figcaption className="mb-1 text-xs text-ink-2">{a.name}</figcaption>
        <video src={url} controls onError={() => setBroken(true)} className="w-full rounded-md border border-line" />
      </figure>
    );
  }
  if (a.name === 'trace') {
    return (
      <div className="flex flex-wrap items-center gap-2 rounded-md border border-line p-3 text-xs">
        <FileText size={14} className="text-ink-2" />
        <span className="font-medium">Trace</span>
        <a href={url} download className="inline-flex items-center gap-1 text-accent-ink hover:underline">
          <Download size={12} /> Download
        </a>
        <span className="w-full text-ink-2">
          Open it with <code className="rounded bg-surface-2 px-1">npx playwright show-trace {a.path}</code>
        </span>
      </div>
    );
  }
  return (
    <a href={url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-accent-ink hover:underline">
      <FileText size={12} /> {a.name}
    </a>
  );
}

function StepTree({ steps, now }: { steps: StepState[]; now: number }) {
  const children = useMemo(() => {
    const map = new Map<string | null, StepState[]>();
    for (const s of steps) {
      const list = map.get(s.parentStepId) ?? [];
      list.push(s);
      map.set(s.parentStepId, list);
    }
    return map;
  }, [steps]);
  const render = (parent: string | null, depth: number): React.ReactNode =>
    (children.get(parent) ?? []).map((s) => (
      <li key={s.stepId}>
        <div
          className={cn('flex items-center gap-2 py-0.5 text-xs', s.error ? 'text-bad-ink' : 'text-ink')}
          style={{ paddingLeft: depth * 14 }}
        >
          <span
            className={cn('size-1.5 shrink-0 rounded-full', s.duration === undefined && 'pulse')}
            style={{ background: s.error ? 'var(--st-failed)' : s.duration === undefined ? 'var(--st-running)' : 'var(--axis)' }}
          />
          <span className="min-w-0 flex-1 truncate">{s.title}</span>
          {s.synthetic && <Badge>closed at stop</Badge>}
          <span className="text-ink-2 tabular">{formatDuration(s.duration ?? now - s.startTime)}</span>
        </div>
        {children.has(s.stepId) && <ul>{render(s.stepId, depth + 1)}</ul>}
      </li>
    ));
  if (!steps.length) return <p className="text-xs text-ink-2">No steps recorded.</p>;
  return <ul>{render(null, 0)}</ul>;
}

export function TestDetail({
  run,
  runId,
  test,
  now,
  onClose,
}: {
  run: RunState;
  runId: string;
  test: TestState;
  now: number;
  onClose: () => void;
}) {
  const [selected, setSelected] = useState(test.attempts.length - 1);
  useEffect(() => setSelected(Math.max(0, test.attempts.length - 1)), [test.testId, test.attempts.length]);
  const attempt = test.attempts[selected];
  const location = `${test.file}:${test.line}`;

  return (
    <aside
      aria-label="Test details"
      className="fixed inset-y-0 right-0 z-40 flex w-[min(720px,100vw)] flex-col border-l border-line bg-surface shadow-2xl"
    >
      <header className="flex items-start gap-3 border-b border-line p-4">
        <div className="min-w-0 flex-1">
          <div className="text-xs text-ink-2">{[test.project, ...test.suitePath].filter(Boolean).join(' › ')}</div>
          <h2 className="mt-0.5 text-base font-semibold text-ink">{test.title}</h2>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <StatusBadge status={test.status} />
            <Badge>
              <span className="font-mono">{location}</span>
            </Badge>
            {test.tags.map((t) => (
              <Badge key={t}>{t}</Badge>
            ))}
            <span className="text-xs text-ink-2 tabular">total {formatDuration(test.duration)}</span>
          </div>
        </div>
        <Button variant="ghost" size="sm" onClick={onClose} aria-label="Close details">
          <X size={16} />
        </Button>
      </header>

      {test.attempts.length > 0 && (
        <nav className="flex gap-1 border-b border-line px-4 py-2" aria-label="Attempts">
          {test.attempts.map((a, i) => (
            <button
              key={a.retry}
              onClick={() => setSelected(i)}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs',
                i === selected ? 'bg-surface-2 font-medium text-ink' : 'text-ink-2 hover:text-ink',
              )}
            >
              <StatusBadge status={a.status === 'running' ? 'running' : a.status} compact />
              {attemptLabel(a)}
            </button>
          ))}
        </nav>
      )}

      <div className="flex-1 space-y-5 overflow-y-auto p-4">
        {!attempt && <p className="text-sm text-ink-2">This test has not started yet.</p>}
        {attempt && (
          <>
            <dl className="grid grid-cols-4 gap-3 text-xs">
              {[
                ['Started', formatTime(attempt.startTime)],
                ['Duration', formatDuration(attempt.duration ?? now - attempt.startTime)],
                ['Worker', attempt.parallelIndex >= 0 ? `#${attempt.parallelIndex}` : '–'],
                ['Status', attempt.status],
              ].map(([k, v]) => (
                <div key={k}>
                  <dt className="text-ink-2">{k}</dt>
                  <dd className="mt-0.5 font-medium text-ink tabular">{v}</dd>
                </div>
              ))}
            </dl>

            {attempt.errors.map((e, i) => (
              <section key={i} className="space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold">
                    Error{attempt.failure && <span className="ml-2 font-normal text-ink-2">· {attempt.failure.category}</span>}
                  </h3>
                  <CopyButton text={[e.message, e.stack].filter(Boolean).join('\n\n')} label="Copy error" />
                </div>
                {e.location && (
                  <p className="font-mono text-xs text-ink-2">
                    {e.location.file}:{e.location.line}:{e.location.column}
                  </p>
                )}
                <pre className="max-h-72 overflow-auto rounded-md bg-surface-2 p-3 text-xs leading-relaxed whitespace-pre-wrap text-ink">
                  {e.message}
                </pre>
                {e.snippet && (
                  <pre className="overflow-auto rounded-md border border-line p-3 text-xs leading-relaxed text-ink">{e.snippet}</pre>
                )}
                {e.stack && (
                  <details className="text-xs">
                    <summary className="cursor-pointer text-ink-2 hover:text-ink">Stack trace</summary>
                    <pre className="mt-2 max-h-64 overflow-auto rounded-md bg-surface-2 p-3 whitespace-pre-wrap">{e.stack}</pre>
                  </details>
                )}
              </section>
            ))}

            {attempt.attachments.some((a) => a.path || a.body) && (
              <section className="space-y-3">
                <h3 className="text-sm font-semibold">Artifacts</h3>
                {attempt.attachments
                  .filter((a) => a.name !== 'error-context')
                  .map((a, i) => (
                    <Artifact key={`${a.name}-${i}`} runId={runId} a={a} />
                  ))}
              </section>
            )}

            <section>
              <h3 className="mb-2 text-sm font-semibold">Steps</h3>
              <StepTree steps={attempt.steps} now={now} />
            </section>

            {attempt.output.length > 0 && (
              <section>
                <h3 className="mb-2 text-sm font-semibold">Console output</h3>
                <pre className="max-h-48 overflow-auto rounded-md bg-surface-2 p-3 text-xs">
                  {attempt.output.map((o, i) => (
                    <span key={i} className={o.stream === 'stderr' ? 'text-bad-ink' : undefined}>
                      {o.text}
                    </span>
                  ))}
                </pre>
              </section>
            )}
          </>
        )}
        <p className="text-[11px] text-ink-3">
          Test id <span className="font-mono">{test.testId}</span> · run {run.runId}
        </p>
      </div>
    </aside>
  );
}
