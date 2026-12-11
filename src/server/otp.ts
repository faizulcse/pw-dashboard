/** The project's Phone OTP settings, in <data dir>/otp-settings.json. */
import fs from 'node:fs';
import path from 'node:path';
import { validateOtpSettings, type OtpSettings } from '../shared/otp';
import type { Project } from './project';

const FILE = 'otp-settings.json';

export function readOtpSettings(project: Project): OtpSettings {
  try {
    return validateOtpSettings(JSON.parse(fs.readFileSync(path.join(project.dataDir, FILE), 'utf8')));
  } catch {
    return {};
  }
}

export function writeOtpSettings(project: Project, settings: OtpSettings): void {
  const file = path.join(project.dataDir, FILE);
  fs.writeFileSync(`${file}.tmp`, `${JSON.stringify(settings, null, 2)}\n`);
  fs.renameSync(`${file}.tmp`, file);
}
