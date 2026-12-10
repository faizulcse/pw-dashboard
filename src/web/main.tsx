import { LoaderCircle } from 'lucide-react';
import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { getServerState } from './lib/api';
import { FirstStart } from './pages/FirstStart';
import { PrintReport } from './pages/PrintReport';
import './styles.css';

// #/print/<run id> is the printable sign-off report on its own (also what the PDF is made from).
const printRun = /^#\/print\/([^/?#]+)/.exec(window.location.hash)?.[1];

/** The dashboard, or the project picker while the server has no project yet. */
function Start() {
  const [screen, setScreen] = useState<'loading' | 'choose' | 'app' | { error: string }>('loading');
  useEffect(() => {
    getServerState()
      .then((s) => setScreen('noProject' in s ? 'choose' : 'app'))
      .catch((e: Error) => setScreen({ error: e.message }));
  }, []);
  if (screen === 'app') return <App />;
  if (screen === 'choose') return <FirstStart onOpened={() => setScreen('app')} />;
  return (
    <div className="flex h-full items-center justify-center gap-2 text-sm text-ink-2">
      {screen === 'loading' ? (
        <>
          <LoaderCircle size={16} className="animate-spin" /> Connecting to pw-dashboard…
        </>
      ) : (
        <>Cannot reach the pw-dashboard server: {screen.error}. Start it with: node scripts/pw-dashboard.mjs start</>
      )}
    </div>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>{printRun ? <PrintReport runId={decodeURIComponent(printRun)} /> : <Start />}</StrictMode>,
);
