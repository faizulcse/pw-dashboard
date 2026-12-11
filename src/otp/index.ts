/**
 * pw-dashboard/otp: reads a one-time code from the SMS inbox of an Android
 * phone on USB (debugging on) through adb, for tests on this machine.
 *
 *   import { receiveOtp } from 'pw-dashboard/otp';
 *   const otp = await receiveOtp(() => page.getByRole('button', { name: 'Send code' }).click());
 *   await page.getByLabel('OTP').fill(otp);
 *
 * Settings come from the options, else from PW_DASHBOARD_OTP (JSON, set by the
 * dashboard for its runs), else the defaults. Message text is never logged.
 */
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { OTP_DEFAULTS, OTP_ENV, type OtpSettings, type PhoneStatus } from '../shared/otp';

export type { OtpSettings };

export type OtpOptions = OtpSettings;

export interface Sms {
  id: number;
  sender: string;
  date: number;
  body: string;
}

const DEFAULTS = OTP_DEFAULTS;

function settings(o: OtpOptions = {}): OtpOptions & typeof DEFAULTS {
  let env: OtpOptions = {};
  try {
    env = JSON.parse(process.env[OTP_ENV] ?? '{}') as OtpOptions;
  } catch {
    // not JSON: ignored
  }
  const pick = <T>(...v: (T | undefined | '')[]) => v.find((x) => x !== undefined && x !== '') as T | undefined;
  return {
    serial: pick(o.serial, env.serial),
    sender: pick(o.sender, env.sender),
    contains: pick(o.contains, env.contains),
    adbPath: pick(o.adbPath, env.adbPath),
    pattern: pick(o.pattern, env.pattern) ?? DEFAULTS.pattern,
    timeoutSeconds: pick(o.timeoutSeconds, env.timeoutSeconds) ?? DEFAULTS.timeoutSeconds,
    pollMs: pick(o.pollMs, env.pollMs) ?? DEFAULTS.pollMs,
  };
}

export function findAdb(adbPath?: string): string {
  if (adbPath) return adbPath;
  const dirs = [
    ...(process.env.PATH ?? '').split(path.delimiter),
    ...[process.env.ANDROID_HOME, process.env.ANDROID_SDK_ROOT].filter(Boolean).map((d) => path.join(d!, 'platform-tools')),
    path.join(os.homedir(), 'Library/Android/sdk/platform-tools'),
    path.join(os.homedir(), 'Android/Sdk/platform-tools'),
  ];
  for (const d of dirs) {
    const f = d && path.join(d, 'adb');
    if (f && fs.existsSync(f)) return f;
  }
  throw new Error('adb not found: install Android platform-tools, or set adbPath');
}

function run(adb: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) =>
    execFile(adb, args, { timeout: 15_000, maxBuffer: 8 << 20 }, (err, stdout, stderr) =>
      err ? reject(new Error(`adb ${args[0] === '-s' ? args[2] : args[0]} failed: ${(stderr || err.message).trim().split('\n')[0]}`)) : resolve(stdout),
    ),
  );
}

export interface Device {
  serial: string;
  state: string;
  model?: string;
}

export async function listDevices(adbPath?: string): Promise<Device[]> {
  const out = await run(findAdb(adbPath), ['devices', '-l']);
  return out
    .split('\n')
    .slice(1)
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      const [serial, state] = l.split(/\s+/);
      return { serial, state, model: /model:(\S+)/.exec(l)?.[1] };
    });
}

/** The phone to use: the one named, or the only one connected. */
export async function pickDevice(o: OtpOptions = {}): Promise<string> {
  const devices = await listDevices(o.adbPath);
  const ok = devices.filter((d) => d.state === 'device');
  if (o.serial) {
    const d = devices.find((x) => x.serial === o.serial);
    if (!d) throw new Error(`Phone ${o.serial} is not connected (adb devices)`);
    if (d.state !== 'device') throw new Error(`Phone ${o.serial} is ${d.state}: accept the USB debugging prompt on it`);
    return d.serial;
  }
  if (ok.length === 1) return ok[0].serial;
  if (ok.length > 1) throw new Error(`${ok.length} phones are connected: set serial to one of ${ok.map((d) => d.serial).join(', ')}`);
  if (devices.length) throw new Error(`Phone ${devices[0].serial} is ${devices[0].state}: accept the USB debugging prompt on it`);
  throw new Error('No Android phone connected: plug it in with USB debugging on');
}

const query = (adb: string, serial: string, q: string) => run(adb, ['-s', serial, 'shell', `content query --uri content://sms/inbox ${q}`]);

function check(out: string): string {
  if (/Permission Denial|SecurityException/.test(out)) throw new Error('The phone does not let adb read the SMS inbox (permission denied)');
  return out;
}

/** The newest inbox message id: messages after it are new. */
export async function smsMark(o: OtpOptions = {}): Promise<number> {
  const s = settings(o);
  const adb = findAdb(s.adbPath);
  const serial = await pickDevice(s);
  const out = check(await query(adb, serial, '--projection _id --sort "_id DESC LIMIT 1"'));
  return Number(/_id=(\d+)/.exec(out)?.[1] ?? 0);
}

/** Inbox messages after id `after`, oldest first. */
export async function smsAfter(after: number, o: OtpOptions = {}): Promise<Sms[]> {
  const s = settings(o);
  return inbox(findAdb(s.adbPath), await pickDevice(s), after);
}

async function inbox(adb: string, serial: string, after: number): Promise<Sms[]> {
  const id = Math.max(0, Math.floor(after));
  const out = check(await query(adb, serial, `--projection _id:address:date:body --where "_id>${id}" --sort "_id ASC"`));
  if (/^No result found/m.test(out)) return [];
  return out
    .split(/\n(?=Row: \d+ )/)
    .map((row) => /^Row: \d+ _id=(\d+), address=(.*?), date=(\d+), body=([\s\S]*)$/.exec(row.replace(/\n$/, '')))
    .filter((m): m is RegExpExecArray => !!m)
    .map((m) => ({ id: Number(m[1]), sender: m[2], date: Number(m[3]), body: m[4] }));
}

/** The code in a message, or undefined when the message does not match the settings. */
export function codeOf(sms: Sms, o: OtpOptions = {}): string | undefined {
  const s = settings(o);
  const senders = (s.sender ?? '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
  if (senders.length && !senders.some((x) => sms.sender.toLowerCase().includes(x))) return undefined;
  if (s.contains && !sms.body.toLowerCase().includes(s.contains.toLowerCase())) return undefined;
  const m = new RegExp(s.pattern).exec(sms.body);
  return m ? (m[1] ?? m[0]) : undefined;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Waits for a matching message after `after` (from smsMark): its code and the message. Stops early when `signal` aborts. */
export async function waitForSms(after: number, o: OtpOptions = {}, signal?: AbortSignal): Promise<{ code: string; sms: Sms }> {
  const s = settings(o);
  const end = Date.now() + s.timeoutSeconds * 1000;
  const adb = findAdb(s.adbPath);
  const serial = await pickDevice(s);
  let seen = 0;
  for (;;) {
    if (signal?.aborted) throw new Error('Stopped waiting for the OTP');
    const list = await inbox(adb, serial, after);
    seen = list.length;
    for (const sms of list) {
      const code = codeOf(sms, s);
      if (code) return { code, sms };
    }
    const left = end - Date.now();
    if (left <= 0) break;
    await sleep(Math.min(s.pollMs, left));
  }
  throw new Error(
    `No OTP within ${s.timeoutSeconds} s${s.sender ? ` from "${s.sender}"` : ''}: ${seen} new message(s), none matched /${s.pattern}/${s.contains ? ` with "${s.contains}"` : ''}`,
  );
}

/** Waits for a matching message after `after` (from smsMark) and returns its code. */
export async function waitForOtp(after: number, o: OtpOptions = {}): Promise<string> {
  return (await waitForSms(after, o)).code;
}

/** adb and the connected phones, with whether each lets adb read its SMS inbox. */
export async function phoneStatus(adbPath?: string): Promise<PhoneStatus> {
  let adb: string;
  try {
    adb = findAdb(adbPath);
  } catch (e) {
    return { error: (e as Error).message, devices: [] };
  }
  let devices: Device[];
  try {
    devices = await listDevices(adb);
  } catch (e) {
    return { adb, error: (e as Error).message, devices: [] };
  }
  const prop = (serial: string, name: string) => run(adb, ['-s', serial, 'shell', `getprop ${name}`]).then((x) => x.trim() || undefined, () => undefined);
  return {
    adb,
    devices: await Promise.all(
      devices.map(async (d) => {
        if (d.state !== 'device') return d;
        const [manufacturer, android, sms] = await Promise.all([
          prop(d.serial, 'ro.product.manufacturer'),
          prop(d.serial, 'ro.build.version.release'),
          query(adb, d.serial, '--projection _id --where "_id<0"').then(
            (out) => (/Permission Denial|SecurityException/.test(out) ? ('denied' as const) : ('ok' as const)),
            () => 'denied' as const,
          ),
        ]);
        return { ...d, manufacturer, android, sms };
      }),
    ),
  };
}

/** One test at a time per phone, across workers: a lock file in the temp folder. */
async function lock(serial: string, waitMs: number): Promise<() => void> {
  const file = path.join(os.tmpdir(), `pw-dashboard-otp-${serial.replace(/[^\w.-]/g, '_')}.lock`);
  const end = Date.now() + waitMs;
  for (;;) {
    try {
      fs.writeFileSync(file, String(process.pid), { flag: 'wx' });
      return () => fs.rmSync(file, { force: true });
    } catch {
      const pid = Number(fs.readFileSync(file, 'utf8') || 0);
      let alive = false;
      try {
        alive = pid > 0 && process.kill(pid, 0);
      } catch {
        alive = false;
      }
      if (!alive) fs.rmSync(file, { force: true });
      else if (Date.now() > end) throw new Error('Another test kept the phone too long');
      else await sleep(250);
    }
  }
}

/** Marks the inbox, runs `send` (which makes the app send the SMS), then waits for the code. */
export async function receiveOtp(send: () => unknown, o: OtpOptions = {}): Promise<string> {
  const s = settings(o);
  const serial = await pickDevice(s);
  const release = await lock(serial, 10 * 60_000);
  try {
    const mark = await smsMark({ ...s, serial });
    await send();
    return await waitForOtp(mark, { ...s, serial });
  } finally {
    release();
  }
}
