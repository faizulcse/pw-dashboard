import { ProjectPicker } from '../components/ProjectPicker';
import { ProjectSetup } from '../components/ProjectSetup';
import { Card, CardHeader } from '../components/ui';
import { useControl } from '../lib/control';

/** Import Project: which project (local, GitHub, new). Its dependencies and browsers are on Explorer Project → Setup. */
export function SetupPage() {
  return (
    <div className="max-w-4xl space-y-4">
      <ProjectPicker />
      <p className="text-sm text-ink-2">
        Then install the project's dependencies and browsers on{' '}
        <a href="#/install" className="font-medium text-accent-ink hover:underline">
          Explorer Project → Setup
        </a>
        .
      </p>
    </div>
  );
}

/** Explorer Project → Setup: the project's dependencies and browsers, with the commands. */
export function InstallTab() {
  const c = useControl();
  return (
    <div className="max-w-4xl">
      <Card>
        <CardHeader
          title="Set up the project"
          subtitle={`Install ${c.status?.project.name ?? 'the project'}'s dependencies and the Playwright browsers it needs. Each step shows its command: run it here, or copy it to a terminal.`}
        />
        <div className="px-4 pb-4">
          <ProjectSetup
            key={c.status?.project.dir}
            onChanged={(s) => {
              // Tests can be listed again once Playwright and the browsers are there.
              if (s.playwright) void c.refreshDiscovery();
            }}
          />
        </div>
      </Card>
    </div>
  );
}
