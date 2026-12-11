/**
 * One Playwright run option as a form field, for the Run settings page and the
 * Run dialog. Empty means "inherit": the field shows what it inherits, and from where.
 */
import type { SafeConfig } from '../../shared/events';
import { OPTION_BY_KEY, showOption, type OptionValue, type RunOption } from '../../shared/run-settings';
import { cn } from '../lib/format';
import { Input, Select } from './ui';

export interface Inherited {
  value?: OptionValue;
  /** Where it comes from: "config", "Run settings", "Playwright default". */
  source: string;
}

/** The config's value of an option, or Playwright's default when the config does not report one. */
export function fromConfig(o: RunOption, config: SafeConfig | undefined): Inherited {
  const v = config && o.fromConfig ? o.fromConfig(config) : undefined;
  return v === undefined ? { source: 'Playwright default' } : { value: v, source: 'config' };
}

/** An option's value as the field's text ('' when unset). */
export function toText(v: OptionValue | undefined): string {
  return v === undefined ? '' : String(v);
}

/** The field's text as a value: undefined for '' (inherit), or an error to show. */
export function fromText(key: string, text: string): { value?: OptionValue; error?: string } {
  const o = OPTION_BY_KEY.get(key)!;
  const t = text.trim();
  if (t === '') return {};
  switch (o.kind) {
    case 'int':
    case 'ms': {
      const n = Number(t);
      if (!Number.isInteger(n) || n < (o.min ?? 0) || n > (o.max ?? Infinity)) return { error: `A whole number from ${o.min ?? 0} to ${o.max}.` };
      return { value: n };
    }
    case 'bool':
      return { value: t === 'true' };
    case 'choice':
      return { value: t };
    case 'text':
      if (key === 'baseURL' && !/^https?:\/\/\S+$/i.test(t)) return { error: 'An http:// or https:// address.' };
      if (/[\r\n]/.test(t) || t.length > 500) return { error: 'One line, at most 500 characters.' };
      return { value: t };
  }
}

const inheritLabel = (o: RunOption, i: Inherited) =>
  i.value === undefined ? (i.source === 'Playwright default' ? 'Playwright default' : `not set (${i.source})`) : `${showOption(o.key, i.value)} (${i.source})`;

export function OptionInput({
  option: o,
  text,
  onChange,
  inherited,
  error,
  className,
}: {
  option: RunOption;
  text: string;
  onChange: (text: string) => void;
  inherited: Inherited;
  error?: string;
  className?: string;
}) {
  if (o.kind === 'bool' || o.kind === 'choice') {
    const choices = o.kind === 'bool' ? [{ value: 'true', label: o.onOff![0] }, { value: 'false', label: o.onOff![1] }] : o.choices!.map((c) => ({ value: c, label: c }));
    return (
      <Select
        label={o.label}
        value={text}
        onChange={onChange}
        options={[{ value: '', label: inheritLabel(o, inherited) }, ...choices]}
        className={cn('w-full', className)}
      />
    );
  }
  const numeric = o.kind !== 'text';
  return (
    <Input
      aria-label={o.label}
      type={numeric ? 'number' : 'text'}
      min={numeric ? o.min : undefined}
      max={numeric ? o.max : undefined}
      value={text}
      onChange={(e) => onChange(e.target.value)}
      placeholder={inherited.value === undefined && o.placeholder ? `${o.placeholder} (${inherited.source === 'Playwright default' ? 'not set' : inherited.source})` : inheritLabel(o, inherited)}
      spellCheck={false}
      autoComplete="off"
      aria-invalid={!!error || undefined}
      className={cn('w-full', o.kind === 'text' && 'font-mono', error && 'border-[color:var(--st-failed)]', className)}
    />
  );
}
