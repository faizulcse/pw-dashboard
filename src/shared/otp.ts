/**
 * Settings for reading OTPs from an Android phone's SMS inbox (Phone OTP page,
 * pw-dashboard/otp). Runs get them as JSON in PW_DASHBOARD_OTP.
 */
export const OTP_ENV = 'PW_DASHBOARD_OTP';

export interface OtpSettings {
  /** adb device serial; empty: the only connected phone. */
  serial?: string;
  /** Sender must contain one of these (comma-separated, any case). */
  sender?: string;
  /** Message must contain this text (any case). */
  contains?: string;
  /** Regular expression for the code: its first group, else the whole match. */
  pattern?: string;
  timeoutSeconds?: number;
  pollMs?: number;
  adbPath?: string;
}

export const OTP_DEFAULTS = { pattern: '\\b(\\d{4,8})\\b', timeoutSeconds: 60, pollMs: 1500 };

/** Status of adb and the phones, for the Phone OTP page. */
export interface PhoneStatus {
  adb?: string;
  error?: string;
  /** adb was not found (or the adb path setting is not a program): the page shows how to install it. */
  adbMissing?: boolean;
  devices: { serial: string; state: string; model?: string; manufacturer?: string; android?: string; sms?: 'ok' | 'denied' }[];
}

export interface OtpResult {
  code: string;
  sender: string;
  receivedAt: number;
}

export class OtpSettingsError extends Error {}

const line = (v: unknown, name: string, max: number): string | undefined => {
  if (v === undefined || v === null || v === '') return undefined;
  if (typeof v !== 'string' || v.length > max || /[\0\r\n]/.test(v)) throw new OtpSettingsError(`${name}: one line, at most ${max} characters`);
  return v.trim() || undefined;
};
const int = (v: unknown, name: string, min: number, max: number): number | undefined => {
  if (v === undefined || v === null || v === '') return undefined;
  if (typeof v !== 'number' || !Number.isInteger(v) || v < min || v > max) throw new OtpSettingsError(`${name}: a whole number from ${min} to ${max}`);
  return v;
};

/** The settings checked; empty fields are left out (the defaults apply). */
export function validateOtpSettings(raw: unknown): OtpSettings {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new OtpSettingsError('expected an object');
  const r = raw as Record<string, unknown>;
  const serial = line(r.serial, 'Phone', 100);
  if (serial && !/^[\w.:-]+$/.test(serial)) throw new OtpSettingsError('Phone: an adb serial (letters, digits, . : - _)');
  const pattern = line(r.pattern, 'Code pattern', 200);
  if (pattern) {
    try {
      new RegExp(pattern);
    } catch {
      throw new OtpSettingsError('Code pattern: not a valid regular expression');
    }
  }
  const out: OtpSettings = {
    serial,
    sender: line(r.sender, 'Sender', 200),
    contains: line(r.contains, 'Message contains', 200),
    pattern,
    timeoutSeconds: int(r.timeoutSeconds, 'Timeout', 5, 600),
    pollMs: int(r.pollMs, 'Check every', 500, 10000),
    adbPath: line(r.adbPath, 'adb path', 500),
  };
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v !== undefined)) as OtpSettings;
}
