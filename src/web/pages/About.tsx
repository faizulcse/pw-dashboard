import { ExternalLink } from 'lucide-react';
import type { AboutInfo } from '../../shared/api';
import { Card, CardHeader, CopyButton, KeyValues } from '../components/ui';
import { formatDateTime } from '../lib/format';

function Path({ value }: { value: string }) {
  return (
    <span className="inline-flex max-w-full items-center gap-1.5">
      <span className="truncate font-mono text-xs" title={value}>
        {value}
      </span>
      <CopyButton text={value} label="" />
    </span>
  );
}

function Link({ href }: { href: string }) {
  return (
    <a href={href} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-accent-ink hover:underline">
      {href.replace(/^https?:\/\//, '').replace(/#readme$/, '')} <ExternalLink size={12} />
    </a>
  );
}

/** The dashboard's version, the server it runs on and the project it has open. */
export function About({ about, error }: { about?: AboutInfo; error?: string }) {
  if (!about) return <p className="text-sm text-ink-2">{error ?? 'Reading the version…'}</p>;
  const s = about.server;
  return (
    <div className="max-w-3xl space-y-4">
      <Card>
        <CardHeader title={`${about.name} ${about.version}`} subtitle={about.description} />
        <div className="px-4 pb-4">
          <KeyValues
            items={[
              ['Version', <span className="font-mono">{about.version}</span>],
              ['License', about.license],
              ['Author', about.author],
              ['Home page', about.homepage && <Link href={about.homepage} />],
              ['Report an issue', about.issues && <Link href={about.issues} />],
            ]}
          />
        </div>
      </Card>

      <Card>
        <CardHeader title="Server" subtitle="The dashboard server answering this page (on this computer only)" />
        <div className="px-4 pb-4">
          <KeyValues
            items={[
              ['Address', <span className="font-mono">{s.url}</span>],
              ['Process', <span className="font-mono">pid {s.pid}</span>],
              ['Running since', formatDateTime(s.startedAt)],
              ['Node.js', <span className="font-mono">{s.node}</span>],
              ['System', `${s.platform} · ${s.arch}`],
              ['Installed in', <Path value={s.installDir} />],
              ['Data folder', <Path value={s.dataDir} />],
            ]}
          />
        </div>
      </Card>

      {about.project && (
        <Card>
          <CardHeader title="Project" subtitle="The Playwright project the dashboard has open" />
          <div className="px-4 pb-4">
            <KeyValues
              items={[
                ['Name', about.project.name],
                ['Folder', <Path value={about.project.dir} />],
                ['Config', <Path value={about.project.configFile} />],
                ['Playwright', <span className="font-mono">{about.project.playwrightVersion}</span>],
                ['Node.js (runs)', <span className="font-mono">{about.project.nodeVersion}</span>],
              ]}
            />
          </div>
        </Card>
      )}
    </div>
  );
}
