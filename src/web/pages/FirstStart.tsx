import { FlaskConical } from 'lucide-react';
import { ProjectPicker } from '../components/ProjectPicker';

/** Shown when the server has no project yet: choose one, then the dashboard opens. */
export function FirstStart({ onOpened }: { onOpened: () => void }) {
  return (
    <div className="flex min-h-full items-start justify-center overflow-y-auto bg-surface-2 p-6 md:items-center">
      <div className="w-full max-w-3xl space-y-4">
        <div className="flex items-center gap-3">
          <FlaskConical size={28} className="text-accent" />
          <div>
            <h1 className="text-xl font-semibold">Welcome to Playwright Dashboard</h1>
            <p className="text-sm text-ink-2">
              Choose your Playwright project: the folder that holds <code className="font-mono">playwright.config.*</code>. It is
              remembered, so next time the dashboard opens it directly. You can switch projects later on the Import Project page.
            </p>
          </div>
        </div>
        <ProjectPicker onOpened={onOpened} />
      </div>
    </div>
  );
}
