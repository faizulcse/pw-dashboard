/**
 * Sorts a test error into a failure category, from Playwright's own message
 * shapes. Rules are ordered from most to least specific; anything no rule
 * matches goes to "Other" instead of being forced into a wrong category.
 *
 * Inside a category, `fingerprint` (the first line with numbers, quoted text,
 * URLs and ids normalized) separates distinct errors of the same kind.
 */
import type { SerializedError } from './events';

export type FailureCategory =
  | 'Strict mode violation'
  | 'Element not visible'
  | 'Element not found'
  | 'Assertion failure'
  | 'API response mismatch'
  | 'Network error'
  | 'Authentication failure'
  | 'Navigation failure'
  | 'Test timeout exceeded'
  | 'Timeout exceeded'
  | 'Browser closed or crashed'
  | 'Test data issue'
  | 'Other';

export interface FailureClass {
  category: FailureCategory;
  fingerprint: string;
  /** First meaningful line of the error, prefix removed. */
  summary: string;
}

interface Rule {
  category: FailureCategory;
  test: (text: string, head: string) => boolean;
}

const HTTP_METHOD = /\b(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\s+\/?\S*/;

const RULES: Rule[] = [
  { category: 'Strict mode violation', test: (t) => /strict mode violation/i.test(t) },
  {
    category: 'Browser closed or crashed',
    test: (t) => /Target (page, context or browser|closed)|browser has (been closed|disconnected)|Page crashed|crashed/i.test(t),
  },
  { category: 'Network error', test: (t) => /net::ERR_|ECONNREFUSED|ECONNRESET|ENOTFOUND|EAI_AGAIN|socket hang up/i.test(t) },
  {
    category: 'Authentication failure',
    test: (t, head) => /\b(401|403)\b|unauthori[sz]ed|forbidden|invalid credentials|session expired/i.test(head) && !/toBeVisible/.test(head),
  },
  {
    category: 'Navigation failure',
    test: (t) => /page\.goto|page\.waitForURL|waitForNavigation|navigating to/i.test(t),
  },
  {
    category: 'API response mismatch',
    test: (t, head) =>
      (HTTP_METHOD.test(head) || /\b(status|response|api)\b/i.test(head)) && /expect\(|toBe|toEqual|toHaveStatus|toBeOK/.test(t),
  },
  {
    category: 'Element not visible',
    test: (t) => /toBeVisible\(\)|to be visible|element is not visible|not visible/i.test(t) && !/not\.toBeVisible/.test(t),
  },
  {
    category: 'Assertion failure',
    test: (t) => /expect\((locator|page|received|response)\)|expect\(.*\)\.(to|not)|Expected:|Received:/.test(t),
  },
  {
    category: 'Element not found',
    test: (t) => /waiting for (locator|getBy|selector)|resolved to 0 elements|element\(s\) not found|no element matches/i.test(t),
  },
  { category: 'Test data issue', test: (t) => /test data|fixture data|ENOENT.*\.(json|csv)|Unexpected token .* in JSON/i.test(t) },
  { category: 'Test timeout exceeded', test: (t) => /Test timeout of \d+ms exceeded/.test(t) },
  { category: 'Timeout exceeded', test: (t) => /Timeout \d+ms exceeded|timed? ?out/i.test(t) },
];

export function summaryOf(error?: SerializedError): string {
  const line = (error?.message ?? error?.value ?? '').split('\n').find((l) => l.trim() !== '') ?? '';
  return line.replace(/^(Error|TimeoutError):\s*/, '').trim();
}

export function normalize(line: string): string {
  return line
    .replace(/https?:\/\/\S+/g, '<url>')
    .replace(/(["'`])(?:(?!\1).)*\1/g, '"…"')
    .replace(/\b[0-9a-f]{8,}\b/gi, '<id>')
    .replace(/\d+(\.\d+)?/g, 'N')
    .replace(/\s+/g, ' ')
    .trim();
}

export function classifyFailure(error?: SerializedError): FailureClass {
  const summary = summaryOf(error);
  const text = [error?.message, error?.value].filter(Boolean).join('\n');
  const head = text.split('\n').slice(0, 3).join('\n');
  const rule = RULES.find((r) => r.test(text, head));
  return { category: rule?.category ?? 'Other', fingerprint: normalize(summary), summary };
}
