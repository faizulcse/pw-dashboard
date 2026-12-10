import { Card, CardHeader, Input, Segmented } from '../components/ui';
import type { Settings as SettingsShape, ThemeChoice } from '../lib/hooks';

export function Settings({ settings, update }: { settings: SettingsShape; update: (p: Partial<SettingsShape>) => void }) {
  return (
    <div className="max-w-3xl space-y-4">
      <Card>
        <CardHeader title="Appearance" />
        <div className="flex items-center justify-between px-4 pb-4 text-sm">
          <span>Theme</span>
          <Segmented<ThemeChoice>
            label="Theme"
            value={settings.theme}
            onChange={(theme) => update({ theme })}
            options={[
              { value: 'system', label: 'System' },
              { value: 'light', label: 'Light' },
              { value: 'dark', label: 'Dark' },
            ]}
          />
        </div>
        <div className="flex items-center justify-between gap-4 border-t border-line px-4 py-3 text-sm">
          <span>
            Recorded-run banner
            <span className="block text-xs text-ink-2">
              The “Report · not live” bar above a recorded run. Its × hides it; it still shows while another run is in progress.
            </span>
          </span>
          <Segmented<'show' | 'hide'>
            label="Recorded-run banner"
            value={settings.showReportBanner ? 'show' : 'hide'}
            onChange={(v) => update({ showReportBanner: v === 'show' })}
            options={[
              { value: 'show', label: 'Show' },
              { value: 'hide', label: 'Hide' },
            ]}
          />
        </div>
      </Card>

      <Card>
        <CardHeader title="Replay" subtitle="How a recorded run plays when you open it" />
        <div className="space-y-3 px-4 pb-4 text-sm">
          <label className="flex items-center justify-between">
            <span>Play from the start when opened</span>
            <input type="checkbox" checked={settings.autoplay} onChange={(e) => update({ autoplay: e.target.checked })} className="size-4 accent-[var(--accent)]" />
          </label>
          <div className="flex items-center justify-between">
            <span>Default speed</span>
            <Segmented<number>
              label="Default replay speed"
              value={settings.replaySpeed}
              onChange={(replaySpeed) => update({ replaySpeed })}
              options={[1, 2, 5, 20].map((s) => ({ value: s, label: `${s}×` }))}
            />
          </div>
        </div>
      </Card>

      <Card>
        <CardHeader title="Stopping a run" subtitle="Used once Stop is available (Phase 5)" />
        <label className="flex items-center justify-between gap-4 px-4 pb-4 text-sm">
          <span>
            Grace period before the runner is killed
            <span className="block text-xs text-ink-2">
              Stop sends Ctrl+C first: Playwright stops scheduling, runs teardown and reports running tests as interrupted.
            </span>
          </span>
          <span className="flex items-center gap-2">
            <Input
              type="number"
              min={1}
              max={120}
              value={settings.stopGraceSeconds}
              onChange={(e) => update({ stopGraceSeconds: Math.min(120, Math.max(1, Number(e.target.value) || 10)) })}
              className="w-20 text-right"
              aria-label="Grace period in seconds"
            />
            s
          </span>
        </label>
      </Card>
    </div>
  );
}
