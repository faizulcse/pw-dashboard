/**
 * Phone OTP: an Android phone on USB (debugging on) whose SMS inbox the tests
 * read one-time codes from, through adb and pw-dashboard/otp. Shows the phone's
 * status, the settings runs get (PW_DASHBOARD_OTP), and a button to try them.
 */
import { CheckCircle2, Copy, Loader2, RefreshCw, Save, Smartphone, XCircle } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { OTP_DEFAULTS, type OtpResult, type OtpSettings, type PhoneStatus } from '../../shared/otp';
import { Button, Card, CardHeader, Empty, Input, Select } from '../components/ui';
import { getOtpSettings, getPhoneStatus, saveOtpSettings, waitForOtp } from '../lib/api';
import { cn } from '../lib/format';

type Form = Record<'serial' | 'sender' | 'contains' | 'pattern' | 'timeoutSeconds' | 'pollMs' | 'adbPath', string>;

const formOf = (s: OtpSettings): Form => ({
  serial: s.serial ?? '',
  sender: s.sender ?? '',
  contains: s.contains ?? '',
  pattern: s.pattern ?? '',
  timeoutSeconds: s.timeoutSeconds === undefined ? '' : String(s.timeoutSeconds),
  pollMs: s.pollMs === undefined ? '' : String(s.pollMs),
  adbPath: s.adbPath ?? '',
});

/** The form as settings, or the first problem. */
function parse(f: Form): { settings: OtpSettings; errors: Partial<Record<keyof Form, string>> } {
  const errors: Partial<Record<keyof Form, string>> = {};
  const settings: OtpSettings = {};
  for (const k of ['serial', 'sender', 'contains', 'pattern', 'adbPath'] as const) if (f[k].trim()) settings[k] = f[k].trim();
  if (settings.pattern) {
    try {
      new RegExp(settings.pattern);
    } catch {
      errors.pattern = 'Not a valid regular expression.';
    }
  }
  const int = (k: 'timeoutSeconds' | 'pollMs', min: number, max: number) => {
    if (!f[k].trim()) return;
    const n = Number(f[k]);
    if (!Number.isInteger(n) || n < min || n > max) errors[k] = `A whole number from ${min} to ${max}.`;
    else settings[k] = n;
  };
  int('timeoutSeconds', 5, 600);
  int('pollMs', 500, 10000);
  return { settings, errors };
}

const USAGE = `import { test } from '@playwright/test';
import { receiveOtp } from 'pw-dashboard/otp';

test('signs in with an SMS code', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('Phone').fill('01700000000');
  // Notes the newest SMS, clicks, then waits for a newer one and returns its code.
  const otp = await receiveOtp(() => page.getByRole('button', { name: 'Send code' }).click());
  await page.getByLabel('OTP').fill(otp);
});`;

const BREW = 'brew install --cask android-platform-tools';

/** adb is not installed, or the adb path setting is wrong: what to do. */
function AdbMissing({ error }: { error?: string }) {
  const mac = navigator.userAgent.includes('Mac');
  return (
    <div className="space-y-2 rounded-md border border-line bg-surface-2 p-3">
      <p className="flex items-center gap-2 font-medium text-ink">
        <XCircle size={16} className="shrink-0" style={{ color: 'var(--st-failed)' }} /> adb is not available
      </p>
      {error && <p className="text-xs text-ink-2">{error}</p>}
      <ol className="list-decimal space-y-1 pl-5 text-xs text-ink-2">
        <li>
          Install Android platform-tools
          {mac ? (
            <>
              {' '}
              with Homebrew: <code className="rounded bg-surface px-1 py-0.5 font-mono text-ink">{BREW}</code>{' '}
              <button type="button" className="font-medium text-accent-ink hover:underline" onClick={() => void navigator.clipboard.writeText(BREW)}>
                Copy
              </button>
              , or{' '}
            </>
          ) : (
            ': '
          )}
          <a className="font-medium text-accent-ink hover:underline" href="https://developer.android.com/tools/releases/platform-tools" target="_blank" rel="noreferrer">
            download it from Android
          </a>
          . Android Studio's SDK Manager installs it too.
        </li>
        <li>If adb is somewhere else, set its full path in the adb path setting below and save.</li>
        <li>Click Check again.</li>
      </ol>
    </div>
  );
}

export function PhoneOtpPage() {
  const [status, setStatus] = useState<PhoneStatus | null>(null);
  const [checking, setChecking] = useState(false);
  const [saved, setSaved] = useState<OtpSettings | null>(null);
  const [form, setForm] = useState<Form>(formOf({}));
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [waiting, setWaiting] = useState<{ until: number } | null>(null);
  const [now, setNow] = useState(Date.now());
  const [result, setResult] = useState<OtpResult | { error: string } | null>(null);
  const stop = useRef<AbortController | null>(null);

  const refresh = () => {
    setChecking(true);
    getPhoneStatus()
      .then(setStatus)
      .catch((e: Error) => setStatus({ error: e.message, devices: [] }))
      .finally(() => setChecking(false));
  };

  useEffect(() => {
    refresh();
    getOtpSettings()
      .then((s) => {
        setSaved(s);
        setForm(formOf(s));
      })
      .catch((e: Error) => setError(e.message));
    return () => stop.current?.abort();
  }, []);

  useEffect(() => {
    if (!waiting) return;
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, [waiting]);

  if (!saved) return error ? <Empty>Cannot read the OTP settings: {error}</Empty> : <Empty>Reading the OTP settings…</Empty>;

  const { settings, errors } = parse(form);
  const invalid = Object.keys(errors).length > 0;
  const dirty = JSON.stringify(settings) !== JSON.stringify(parse(formOf(saved)).settings);
  const set = (k: keyof Form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const ready = status?.devices.filter((d) => d.state === 'device') ?? [];

  const save = async () => {
    setBusy(true);
    setError(undefined);
    try {
      const s = await saveOtpSettings(settings);
      setSaved(s);
      setForm(formOf(s));
      setDone(true);
      setTimeout(() => setDone(false), 2000);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const tryIt = async () => {
    const c = new AbortController();
    stop.current = c;
    setResult(null);
    setWaiting({ until: Date.now() + (settings.timeoutSeconds ?? OTP_DEFAULTS.timeoutSeconds) * 1000 });
    try {
      setResult(await waitForOtp(settings, c.signal));
    } catch (e) {
      if (!c.signal.aborted) setResult({ error: (e as Error).message });
    } finally {
      setWaiting(null);
    }
  };

  const field = (k: keyof Form, label: string, help: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <label className="block">
      <span className="mb-1.5 block text-xs font-medium text-ink-2">{label}</span>
      <Input
        value={form[k]}
        onChange={set(k)}
        spellCheck={false}
        autoComplete="off"
        aria-invalid={!!errors[k] || undefined}
        className={cn('w-full', errors[k] && 'border-[color:var(--st-failed)]')}
        {...props}
      />
      <span className="mt-1 block text-xs" style={errors[k] ? { color: 'var(--st-failed)' } : undefined}>
        <span className={errors[k] ? '' : 'text-ink-2'}>{errors[k] ?? help}</span>
      </span>
    </label>
  );

  return (
    <div className="max-w-4xl space-y-4">
      <Card className="overflow-hidden">
        <CardHeader
          title="Phone"
          subtitle="An Android phone on USB with USB debugging on. Tests read the OTP from its SMS inbox through adb."
          action={
            <Button size="sm" onClick={refresh} disabled={checking}>
              <RefreshCw size={14} className={cn(checking && 'animate-spin')} /> Check again
            </Button>
          }
        />
        <div className="space-y-2 border-t border-line px-4 py-3 text-sm">
          {!status ? (
            <p className="text-ink-2">Looking for adb and phones…</p>
          ) : status.adbMissing ? (
            <AdbMissing error={status.error} />
          ) : (
            <>
              <p className="text-xs text-ink-2">
                adb: {status.adb ? <code className="font-mono">{status.adb}</code> : <span style={{ color: 'var(--st-failed)' }}>{status.error}</span>}
              </p>
              {status.adb && status.error && <p style={{ color: 'var(--st-failed)' }}>{status.error}</p>}
              {status.adb && !status.error && status.devices.length === 0 && (
                <p className="text-ink-2">
                  No phone connected. Turn on Developer options and USB debugging on the phone, plug it in and accept the "Allow USB debugging?"
                  prompt.
                </p>
              )}
              {status.devices.map((d) => {
                const ok = d.state === 'device' && d.sms === 'ok';
                return (
                  <div key={d.serial} className="flex flex-wrap items-center gap-2">
                    {ok ? (
                      <CheckCircle2 size={16} style={{ color: 'var(--st-passed)' }} />
                    ) : (
                      <XCircle size={16} style={{ color: 'var(--st-failed)' }} />
                    )}
                    <Smartphone size={15} className="text-ink-2" />
                    <span className="font-medium text-ink">{[d.manufacturer, d.model?.replace(/_/g, ' ')].filter(Boolean).join(' ') || d.serial}</span>
                    {d.android && <span className="text-xs text-ink-2">Android {d.android}</span>}
                    <code className="font-mono text-xs text-ink-2">{d.serial}</code>
                    <span className="text-xs" style={ok ? undefined : { color: 'var(--st-failed)' }}>
                      {d.state === 'unauthorized'
                        ? 'Unauthorized: accept the USB debugging prompt on the phone'
                        : d.state !== 'device'
                          ? d.state
                          : d.sms === 'ok'
                            ? 'SMS inbox readable'
                            : 'The phone does not let adb read SMS'}
                    </span>
                  </div>
                );
              })}
            </>
          )}
        </div>
      </Card>

      <Card className="overflow-hidden">
        <CardHeader
          title="OTP settings"
          subtitle="Every run from the dashboard gets these (PW_DASHBOARD_OTP); options in a test win over them. Empty fields use the defaults."
          action={
            <div className="flex items-center gap-2">
              {error && (
                <span className="text-xs" style={{ color: 'var(--st-failed)' }} role="alert">
                  {error}
                </span>
              )}
              <Button size="sm" onClick={() => setForm(formOf(saved))} disabled={!dirty || busy}>
                Discard
              </Button>
              <Button size="sm" variant="default" onClick={() => void save()} disabled={!dirty || invalid || busy}>
                <Save size={14} /> {done ? 'Saved' : 'Save'}
              </Button>
            </div>
          }
        />
        <div className="grid gap-4 border-t border-line px-4 py-4 sm:grid-cols-2">
          <label className="block">
            <span className="mb-1.5 block text-xs font-medium text-ink-2">Phone</span>
            <Select
              label="Phone"
              value={form.serial}
              onChange={(v) => setForm((f) => ({ ...f, serial: v }))}
              options={[
                { value: '', label: 'The only connected phone' },
                ...[...new Set([...ready.map((d) => d.serial), ...(form.serial ? [form.serial] : [])])].map((s) => {
                  const d = ready.find((x) => x.serial === s);
                  return { value: s, label: d ? `${[d.manufacturer, d.model].filter(Boolean).join(' ')} (${s})` : `${s} (not connected)` };
                }),
              ]}
              className="w-full"
            />
            <span className="mt-1 block text-xs text-ink-2">Choose one when more than one phone is plugged in.</span>
          </label>
          {field('sender', 'Sender contains', 'One or more, comma-separated, any case, e.g. MyBank, 16247. Empty: any sender.', {
            placeholder: 'any sender',
            maxLength: 200,
          })}
          {field('contains', 'Message contains', 'Only messages with this text, e.g. login code. Empty: any message.', {
            placeholder: 'any message',
            maxLength: 200,
          })}
          {field('pattern', 'Code pattern', 'A regular expression; its first group is the code. Default: the first 4–8 digit number.', {
            placeholder: OTP_DEFAULTS.pattern,
            maxLength: 200,
            className: cn('w-full font-mono', errors.pattern && 'border-[color:var(--st-failed)]'),
          })}
          {field('timeoutSeconds', 'Timeout (seconds)', 'How long a test waits for the SMS (5–600).', {
            type: 'number',
            placeholder: `${OTP_DEFAULTS.timeoutSeconds}`,
          })}
          {field('pollMs', 'Check every (ms)', 'How often the inbox is read while waiting (500–10000).', {
            type: 'number',
            placeholder: `${OTP_DEFAULTS.pollMs}`,
          })}
          {field('adbPath', 'adb path', 'Empty: found on PATH, ANDROID_HOME or the usual Android SDK folders.', {
            placeholder: status?.adb ?? 'adb',
            maxLength: 500,
            className: 'w-full font-mono',
          })}
        </div>
      </Card>

      <Card className="overflow-hidden">
        <CardHeader title="Try it" subtitle="Waits for the next SMS that matches the settings above (saved or not) and shows its code. Nothing is stored." />
        <div className="space-y-3 border-t border-line px-4 py-4">
          <div className="flex flex-wrap items-center gap-2">
            {waiting ? (
              <>
                <Loader2 size={16} className="animate-spin text-ink-2" />
                <span className="text-sm text-ink">
                  Waiting for an SMS… {Math.max(0, Math.ceil((waiting.until - now) / 1000))} s left. Send an OTP to the phone now.
                </span>
                <Button size="sm" onClick={() => stop.current?.abort()}>
                  Stop
                </Button>
              </>
            ) : (
              <Button
                variant="default"
                onClick={() => void tryIt()}
                disabled={invalid || ready.length === 0}
                title={ready.length ? undefined : status?.adbMissing ? 'Install adb first' : 'Connect a phone first'}
              >
                <Smartphone size={14} /> Wait for the next OTP
              </Button>
            )}
          </div>
          {result &&
            ('error' in result ? (
              <p className="text-sm" style={{ color: 'var(--st-failed)' }} role="alert">
                {result.error}
              </p>
            ) : (
              <div className="flex flex-wrap items-center gap-3 rounded-md border border-line bg-surface-2 px-3 py-2">
                <span className="font-mono text-2xl font-semibold tracking-widest text-ink">{result.code}</span>
                <span className="text-xs text-ink-2">
                  from <b className="font-medium text-ink">{result.sender}</b> at {new Date(result.receivedAt).toLocaleTimeString()}
                </span>
              </div>
            ))}
        </div>
      </Card>

      <Card className="overflow-hidden">
        <CardHeader
          title="Use it in a test"
          subtitle="Install pw-dashboard in the test project (npm install --save-dev pw-dashboard), then:"
          action={
            <Button size="sm" variant="ghost" onClick={() => void navigator.clipboard.writeText(USAGE)}>
              <Copy size={14} /> Copy
            </Button>
          }
        />
        <pre className="overflow-x-auto border-t border-line bg-surface-2 px-4 py-3 font-mono text-xs text-ink">{USAGE}</pre>
        <ul className="list-disc space-y-1 border-t border-line py-3 pr-4 pl-8 text-xs text-ink-2">
          <li>
            <code className="font-mono">receiveOtp(send, options?)</code> takes the same options as the settings above, e.g.{' '}
            <code className="font-mono">{"{ sender: 'MyBank', timeoutSeconds: 90 }"}</code>. For more control:{' '}
            <code className="font-mono">smsMark()</code>, then <code className="font-mono">waitForOtp(mark)</code>.
          </li>
          <li>One phone serves one test at a time: tests on other workers wait for it, so a long OTP wait slows them down.</li>
          <li>Message text is never logged. The code itself is filled like any value, so it shows in traces and reports.</li>
          <li>The phone must be plugged into the machine that runs the tests.</li>
        </ul>
      </Card>
    </div>
  );
}
