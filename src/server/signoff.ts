/**
 * Sign-off storage and the PDF.
 *
 * - The profile (report details and criteria) is kept per project in
 *   <data dir>/signoff-profile.json.
 * - A sign-off is kept with its run in <run>/signoff.json.
 * - The PDF is the dashboard's own print view (#/print/<run id>) rendered by
 *   Chromium from the project's own Playwright, so it looks exactly like
 *   "Print" in the browser.
 */
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { DEFAULT_PROFILE, validateProfile, type SignoffProfile, type SignoffRecord } from '../shared/signoff';
import type { Project } from './project';

const PROFILE_FILE = 'signoff-profile.json';
const RECORD_FILE = 'signoff.json';
const PDF_TIMEOUT_MS = 60_000;

function writeJson(file: string, value: unknown): void {
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`);
  fs.renameSync(tmp, file);
}

export function readProfile(project: Project): SignoffProfile {
  try {
    return validateProfile(JSON.parse(fs.readFileSync(path.join(project.dataDir, PROFILE_FILE), 'utf8')));
  } catch {
    return DEFAULT_PROFILE;
  }
}

export function writeProfile(project: Project, profile: SignoffProfile): void {
  writeJson(path.join(project.dataDir, PROFILE_FILE), profile);
}

export function readRecord(runDir: string): SignoffRecord | null {
  try {
    return JSON.parse(fs.readFileSync(path.join(runDir, RECORD_FILE), 'utf8')) as SignoffRecord;
  } catch {
    return null;
  }
}

export function writeRecord(runDir: string, record: SignoffRecord): void {
  writeJson(path.join(runDir, RECORD_FILE), record);
}

export class PdfError extends Error {}

interface PlaywrightLike {
  chromium: {
    launch(o: { headless: boolean }): Promise<{
      newPage(o: object): Promise<{
        goto(url: string, o: object): Promise<unknown>;
        waitForSelector(s: string, o: object): Promise<unknown>;
        pdf(o: object): Promise<Buffer>;
      }>;
      close(): Promise<void>;
    }>;
  };
}

/** Renders the print view of a run to PDF with the project's Chromium. */
export async function renderPdf(project: Project, url: string, footer: string): Promise<Buffer> {
  let pw: PlaywrightLike;
  try {
    pw = createRequire(path.join(project.dir, 'noop.js'))('@playwright/test') as PlaywrightLike;
  } catch (e) {
    throw new PdfError(`could not load Playwright from the project: ${(e as Error).message}`);
  }
  let browser: Awaited<ReturnType<PlaywrightLike['chromium']['launch']>>;
  try {
    browser = await pw.chromium.launch({ headless: true });
  } catch (e) {
    const first = (e as Error).message.split('\n').find((l) => l.trim()) ?? 'unknown error';
    throw new PdfError(`Chromium is not available for this project (${first}). Use Print and choose "Save as PDF".`);
  }
  try {
    const page = await browser.newPage({ viewport: { width: 1000, height: 1400 } });
    await page.goto(url, { waitUntil: 'load', timeout: PDF_TIMEOUT_MS });
    await page.waitForSelector('[data-report-ready="1"]', { timeout: PDF_TIMEOUT_MS });
    const esc = (s: string) => s.replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]!);
    return await page.pdf({
      format: 'A4',
      printBackground: true,
      margin: { top: '14mm', bottom: '16mm', left: '12mm', right: '12mm' },
      displayHeaderFooter: true,
      headerTemplate: '<div></div>',
      footerTemplate: `<div style="font-family:system-ui,sans-serif;font-size:8px;color:#666;width:100%;padding:0 12mm;display:flex;justify-content:space-between"><span>${esc(footer)}</span><span>Page <span class="pageNumber"></span> of <span class="totalPages"></span></span></div>`,
    });
  } finally {
    await browser.close().catch(() => undefined);
  }
}
