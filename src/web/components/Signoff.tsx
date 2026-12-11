import { CircleAlert, CircleCheck, CircleX, FileDown, LoaderCircle, Plus, Printer, Save, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { markIncomplete, reduceEvents, type RunState } from '../../shared/run-state';
import {
  DECISION_LABEL,
  DEFAULT_PROFILE,
  evaluate,
  type Decision,
  type SignoffProfile,
  type SignoffRecord,
} from '../../shared/signoff';
import { downloadSignoffPdf, fetchEvents, getSignoff, getSignoffProfile, printUrl, saveSignoff, saveSignoffProfile } from '../lib/api';
import { useControl } from '../lib/control';
import { cn, formatDateTime } from '../lib/format';
import { Button, Card, CardHeader, Dialog, Input, Segmented } from './ui';

const textarea =
  'w-full rounded-md border border-line bg-surface px-2.5 py-1.5 text-sm text-ink placeholder:text-ink-3 focus-visible:outline-2 focus-visible:outline-accent';

function Field({ label, children, required }: { label: string; children: ReactNode; required?: boolean }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-medium text-ink-2">
        {label}
        {required && <span aria-hidden> *</span>}
      </span>
      {children}
    </label>
  );
}

type TextKey = 'organization' | 'product' | 'release' | 'build' | 'reference' | 'tester' | 'testerRole' | 'approver' | 'approverRole';

const TEXT_FIELDS: { key: TextKey; label: string; placeholder: string; required?: boolean }[] = [
  { key: 'tester', label: 'QA tester name', placeholder: 'Full name', required: true },
  { key: 'testerRole', label: 'QA tester role', placeholder: 'QA Engineer' },
  { key: 'approver', label: 'Approver name', placeholder: 'e.g. product owner' },
  { key: 'approverRole', label: 'Approver role', placeholder: 'Product Owner' },
  { key: 'organization', label: 'Organization / team', placeholder: 'Shown at the top' },
  { key: 'product', label: 'Product / application', placeholder: 'Defaults to the project name' },
  { key: 'release', label: 'Release / version', placeholder: 'e.g. 2.4.0' },
  { key: 'build', label: 'Build', placeholder: 'e.g. #1287 or commit' },
  { key: 'reference', label: 'Ticket / reference', placeholder: 'e.g. REL-42' },
];

/** The text details and custom fields of a profile. */
function DetailFields({ value, onChange }: { value: SignoffProfile; onChange: (p: SignoffProfile) => void }) {
  const setCustom = (custom: SignoffProfile['custom']) => onChange({ ...value, custom });
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3">
        {TEXT_FIELDS.map((f) => (
          <Field key={f.key} label={f.label} required={f.required}>
            <Input value={value[f.key]} onChange={(e) => onChange({ ...value, [f.key]: e.target.value })} placeholder={f.placeholder} maxLength={200} className="w-full" />
          </Field>
        ))}
      </div>
      <fieldset>
        <legend className="mb-1 text-xs font-medium text-ink-2">More fields (label and value, shown under Details)</legend>
        <div className="space-y-2">
          {value.custom.map((f, i) => (
            <div key={i} className="grid grid-cols-[minmax(0,12rem)_minmax(0,1fr)_auto] gap-2">
              <Input
                aria-label={`Field ${i + 1} label`}
                value={f.label}
                onChange={(e) => setCustom(value.custom.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))}
                placeholder="Label, e.g. Test cycle"
                maxLength={60}
              />
              <Input
                aria-label={`Field ${i + 1} value`}
                value={f.value}
                onChange={(e) => setCustom(value.custom.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)))}
                placeholder="Value"
                maxLength={200}
              />
              <button
                type="button"
                onClick={() => setCustom(value.custom.filter((_, j) => j !== i))}
                aria-label={`Remove field ${f.label || i + 1}`}
                className="inline-flex h-8 items-center rounded-md border border-line px-2.5 text-ink-2 hover:text-ink"
              >
                <Trash2 size={13} />
              </button>
            </div>
          ))}
          <button
            type="button"
            disabled={value.custom.length >= 20}
            onClick={() => setCustom([...value.custom, { label: '', value: '' }])}
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-dashed border-line px-2.5 text-xs text-ink-2 hover:text-ink disabled:opacity-50"
          >
            <Plus size={13} /> Add field
          </button>
        </div>
      </fieldset>
    </div>
  );
}

function Sections({ value, onChange }: { value: SignoffProfile; onChange: (p: SignoffProfile) => void }) {
  const items: [keyof SignoffProfile['sections'], string][] = [
    ['resultsByProject', 'Results by project'],
    ['failureReasons', 'Top failure reasons'],
    ['failedTests', 'Failed tests'],
    ['flakyTests', 'Flaky tests'],
  ];
  return (
    <fieldset>
      <legend className="mb-1 text-xs font-medium text-ink-2">Include in the report</legend>
      <div className="flex flex-wrap gap-x-5 gap-y-1.5 text-sm">
        {items.map(([k, label]) => (
          <label key={k} className="flex items-center gap-2">
            <input
              type="checkbox"
              className="size-4 accent-[var(--accent)]"
              checked={value.sections[k]}
              onChange={(e) => onChange({ ...value, sections: { ...value.sections, [k]: e.target.checked } })}
            />
            {label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/* ---------- Settings: defaults and criteria, per project ---------- */

export function SignoffSettings() {
  const c = useControl();
  const projectDir = c.status?.project.dir;
  const [profile, setProfile] = useState<SignoffProfile>();
  const [saved, setSaved] = useState<SignoffProfile>();
  const [message, setMessage] = useState<{ ok: boolean; text: string }>();

  useEffect(() => {
    if (!projectDir) return;
    getSignoffProfile()
      .then((p) => {
        setProfile(p);
        setSaved(p);
      })
      .catch((e: Error) => setMessage({ ok: false, text: e.message }));
  }, [projectDir]);

  if (!profile) return null;
  const crit = profile.criteria;
  const setCrit = (patch: Partial<SignoffProfile['criteria']>) => setProfile({ ...profile, criteria: { ...crit, ...patch } });
  const dirty = JSON.stringify(profile) !== JSON.stringify(saved);

  return (
    <Card>
      <CardHeader
        title="Sign-off settings"
        subtitle={`Details and go-live criteria for ${c.status?.project.name ?? 'this project'}. Every sign-off starts from these.`}
      />
      <form
        className="space-y-5 px-4 pb-4"
        onSubmit={(e) => {
          e.preventDefault();
          setMessage(undefined);
          saveSignoffProfile(profile)
            .then((p) => {
              setProfile(p);
              setSaved(p);
              setMessage({ ok: true, text: 'Saved.' });
            })
            .catch((err: Error) => setMessage({ ok: false, text: err.message }));
        }}
      >
        <DetailFields value={profile} onChange={setProfile} />

        <fieldset className="space-y-3">
          <legend className="mb-1 text-xs font-medium text-ink-2">Go-live criteria: a run that meets all of them is recommended GO</legend>
          <div className="grid grid-cols-3 gap-3">
            <Field label="Minimum pass rate (%)">
              <Input
                type="number"
                min={0}
                max={100}
                step={0.1}
                value={crit.minPassRate}
                onChange={(e) => setCrit({ minPassRate: Math.min(100, Math.max(0, Number(e.target.value))) })}
                className="w-full"
              />
            </Field>
            <Field label="Most failed tests allowed">
              <Input
                type="number"
                min={0}
                value={crit.maxFailed}
                onChange={(e) => setCrit({ maxFailed: Math.max(0, Math.floor(Number(e.target.value))) })}
                className="w-full"
              />
            </Field>
            <Field label="Most flaky tests allowed">
              <Input
                type="number"
                min={0}
                value={crit.maxFlaky ?? ''}
                placeholder="no limit"
                onChange={(e) => setCrit({ maxFlaky: e.target.value === '' ? null : Math.max(0, Math.floor(Number(e.target.value))) })}
                className="w-full"
              />
            </Field>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="size-4 accent-[var(--accent)]"
              checked={crit.requireCompleteRun}
              onChange={(e) => setCrit({ requireCompleteRun: e.target.checked })}
            />
            The run must finish on its own with every test run (not stopped, killed or crashed)
          </label>
        </fieldset>

        <Sections value={profile} onChange={setProfile} />

        <div className="flex items-center gap-3">
          <Button type="submit" variant="default" disabled={!dirty}>
            <Save size={14} /> Save
          </Button>
          <Button type="button" variant="ghost" onClick={() => setProfile({ ...DEFAULT_PROFILE, tester: profile.tester, testerRole: profile.testerRole })}>
            Reset criteria and fields
          </Button>
          {/* An error stays visible; "Saved." only until the next edit. */}
          {dirty && message?.ok !== false && <span className="text-xs text-ink-2">Unsaved changes: Save to use them in sign-offs.</span>}
          {message && (!message.ok || !dirty) && (
            <span role="status" className="text-xs" style={{ color: message.ok ? undefined : 'var(--st-failed)' }}>
              {message.text}
            </span>
          )}
        </div>
      </form>
    </Card>
  );
}

/* ---------- the sign-off of one run ---------- */

/** Same report details (criteria aside). */
function sameDetails(a: SignoffProfile, b: SignoffProfile): boolean {
  const strip = ({ criteria: _c, ...rest }: SignoffProfile) => JSON.stringify(rest);
  return strip(a) === strip(b);
}

export const DECISION_ICON: Record<Decision, typeof CircleCheck> = { go: CircleCheck, 'go-with-conditions': CircleAlert, 'no-go': CircleX };
export const DECISION_COLOR: Record<Decision, string> = {
  go: 'var(--st-passed)',
  'go-with-conditions': 'var(--st-flaky)',
  'no-go': 'var(--st-failed)',
};

/** Signs off one finished run. Judged on the run's final results (not a replay in progress). */
export function SignoffDialog({ open, onClose, runId }: { open: boolean; onClose: () => void; runId: string }) {
  const [state, setState] = useState<RunState>();
  const [defaults, setDefaults] = useState<SignoffProfile>();
  const [profile, setProfile] = useState<SignoffProfile>(DEFAULT_PROFILE);
  const [existing, setExisting] = useState<SignoffRecord | null>(null);
  const [decision, setDecision] = useState<Decision>('no-go');
  const [conditions, setConditions] = useState('');
  const [notes, setNotes] = useState('');
  const [keepDefaults, setKeepDefaults] = useState(false);
  const [busy, setBusy] = useState<'pdf' | 'print' | null>(null);
  const [error, setError] = useState<string>();

  const { recommendation, results } = useMemo(
    () => (state ? evaluate(state, (defaults ?? DEFAULT_PROFILE).criteria) : { recommendation: 'no-go' as const, results: [] }),
    [state, defaults],
  );

  useEffect(() => {
    if (!open) return;
    setError(undefined);
    setDefaults(undefined);
    Promise.all([getSignoffProfile(), getSignoff(runId), fetchEvents(runId)])
      .then(([p, record, events]) => {
        const reduced = reduceEvents(events);
        if (!reduced) throw new Error('this run has no results to sign off');
        const final = markIncomplete(reduced);
        setState(final);
        setDefaults(p);
        setExisting(record);
        // Details always start from the current Settings, so changes there reach
        // the report. A run signed before keeps its decision, conditions and notes.
        setProfile(p);
        setConditions(record?.conditions ?? '');
        setNotes(record?.notes ?? '');
        setKeepDefaults(!p.tester);
        setDecision(record?.decision ?? evaluate(final, p.criteria).recommendation);
      })
      .catch((e: Error) => setError(e.message));
  }, [open, runId]);

  const overriding = decision !== 'no-go' && recommendation === 'no-go';
  const problem = !profile.tester.trim()
    ? 'Enter the QA tester name.'
    : decision === 'go-with-conditions' && !conditions.trim()
      ? 'List the conditions for go-live.'
      : overriding && !notes.trim()
        ? 'The run does not meet the go-live criteria: explain in the notes why it is a GO.'
        : undefined;

  const sign = async (): Promise<boolean> => {
    setError(undefined);
    try {
      await saveSignoff(runId, { decision, conditions, notes, profile });
      if (keepDefaults && defaults) {
        const { criteria: _c, ...details } = profile;
        await saveSignoffProfile({ ...defaults, ...details, criteria: defaults.criteria });
      }
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Go-live sign-off"
      size="lg"
      footer={
        <>
          <span className="mr-auto self-center text-xs text-ink-2">{problem ?? 'Saving replaces an earlier sign-off of this run.'}</span>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            disabled={!!problem || !!busy || !defaults}
            onClick={async () => {
              setBusy('print');
              // Opened before the save so the browser does not block the window.
              const win = window.open('about:blank', '_blank');
              const ok = await sign();
              setBusy(null);
              if (ok && win) win.location.href = printUrl(runId, true);
              else win?.close();
            }}
          >
            <Printer size={14} /> Print
          </Button>
          <Button
            variant="default"
            disabled={!!problem || !!busy || !defaults}
            onClick={async () => {
              setBusy('pdf');
              if (await sign()) {
                try {
                  await downloadSignoffPdf(runId);
                } catch (e) {
                  setError((e as Error).message);
                }
              }
              setBusy(null);
            }}
          >
            {busy === 'pdf' ? <LoaderCircle size={14} className="animate-spin" /> : <FileDown size={14} />} Download PDF
          </Button>
        </>
      }
    >
      {!defaults ? (
        <p className="py-6 text-center">{error ?? 'Loading…'}</p>
      ) : (
        <div className="space-y-5 text-ink">
          {existing && (
            <div className="space-y-1 rounded-md bg-surface-2 px-3 py-2 text-xs text-ink-2">
              <p>
                Signed off <strong className="text-ink">{DECISION_LABEL[existing.decision]}</strong> by {existing.profile.tester} on{' '}
                {formatDateTime(existing.signedAt)}. The details below are from Settings now.
              </p>
              {defaults && !sameDetails(existing.profile, defaults) && (
                <p className="flex flex-wrap items-center gap-2">
                  {sameDetails(profile, existing.profile) ? 'Using the details of that sign-off.' : 'That sign-off used different details.'}
                  {!sameDetails(profile, existing.profile) && (
                    <button
                      type="button"
                      className="font-medium text-accent-ink hover:underline"
                      onClick={() => setProfile({ ...existing.profile, criteria: defaults.criteria })}
                    >
                      Use those instead
                    </button>
                  )}
                  {!sameDetails(profile, defaults) && (
                    <button type="button" className="font-medium text-accent-ink hover:underline" onClick={() => setProfile(defaults)}>
                      Back to Settings
                    </button>
                  )}
                </p>
              )}
            </div>
          )}

          <section>
            <div className="mb-1.5 flex items-center gap-2 text-xs font-medium text-ink-2">
              Go-live criteria recommend
              <span
                className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-semibold"
                style={{ borderColor: DECISION_COLOR[recommendation], color: 'var(--ink)' }}
              >
                {recommendation === 'go' ? <CircleCheck size={12} style={{ color: DECISION_COLOR.go }} /> : <CircleX size={12} style={{ color: DECISION_COLOR['no-go'] }} />}
                {recommendation === 'go' ? 'GO' : 'NO-GO'}
              </span>
              <a href="#/signoff" onClick={onClose} className="ml-auto font-normal text-accent-ink hover:underline">
                Change criteria
              </a>
            </div>
            <ul className="divide-y divide-line rounded-md border border-line text-sm">
              {results.map((r) => (
                <li key={r.label} className="flex items-center gap-2 px-3 py-1.5">
                  {r.met ? (
                    <CircleCheck size={14} style={{ color: 'var(--st-passed)' }} aria-label="Met" />
                  ) : (
                    <CircleX size={14} style={{ color: 'var(--st-failed)' }} aria-label="Not met" />
                  )}
                  <span className="w-32">{r.label}</span>
                  <span className="text-ink-2">{r.expected}</span>
                  <span className="ml-auto tabular">{r.actual}</span>
                </li>
              ))}
            </ul>
          </section>

          <section className="space-y-2">
            <div className="text-xs font-medium text-ink-2">Decision</div>
            <Segmented<Decision>
              label="Decision"
              value={decision}
              onChange={setDecision}
              options={(['go', 'go-with-conditions', 'no-go'] as Decision[]).map((d) => ({ value: d, label: DECISION_LABEL[d] }))}
            />
            <p className="flex items-center gap-1.5 text-xs text-ink-2">
              {(() => {
                const Icon = DECISION_ICON[decision];
                return <Icon size={13} style={{ color: DECISION_COLOR[decision] }} />;
              })()}
              {decision === 'go'
                ? 'Ready for go-live.'
                : decision === 'go-with-conditions'
                  ? 'Ready for go-live once the conditions below are met.'
                  : 'Not ready for go-live.'}
            </p>
            {decision === 'go-with-conditions' && (
              <Field label="Conditions" required>
                <textarea rows={3} maxLength={4000} value={conditions} onChange={(e) => setConditions(e.target.value)} className={textarea} placeholder="One per line" />
              </Field>
            )}
            <Field label={overriding ? 'Notes: why GO although the criteria are not met' : 'Notes'} required={overriding}>
              <textarea
                rows={3}
                maxLength={4000}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className={cn(textarea, overriding && !notes.trim() && 'border-[color:var(--st-failed)]')}
                placeholder="Known issues, risks, scope not covered…"
              />
            </Field>
          </section>

          <section className="space-y-3">
            <div className="text-xs font-medium text-ink-2">Report details</div>
            <DetailFields value={profile} onChange={setProfile} />
            <Sections value={profile} onChange={setProfile} />
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" className="size-4 accent-[var(--accent)]" checked={keepDefaults} onChange={(e) => setKeepDefaults(e.target.checked)} />
              Use these details as the defaults for this project
            </label>
          </section>

          {error && (
            <p role="alert" className="text-sm whitespace-pre-wrap" style={{ color: 'var(--st-failed)' }}>
              {error}
            </p>
          )}
        </div>
      )}
    </Dialog>
  );
}
