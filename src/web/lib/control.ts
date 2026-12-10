import { createContext, useContext } from 'react';
import type { BrowserSession, Discovery, RunMeta, RunRequest, ServerStatus } from '../../shared/api';
import type { Connection } from './hooks';

export interface Control {
  connection: Connection;
  status: ServerStatus | null;
  discovery?: Discovery;
  discoveryError?: string;
  /** A run is starting, running or stopping. */
  busy: boolean;
  /** Meta of the run being viewed (live or stored). */
  viewedMeta?: RunMeta;
  /** The viewed run is the live one. */
  viewingLive: boolean;
  start: (request: RunRequest) => Promise<boolean>;
  /** Opens the stop confirmation. */
  requestStop: () => void;
  /** Opens the run dialog, optionally prefilled. */
  openRunDialog: (prefill?: RunRequest) => void;
  refreshDiscovery: () => Promise<void>;
  /** Playwright browsers on this computer (null until first loaded). */
  browsers: BrowserSession[] | null;
  refreshBrowsers: () => Promise<void>;
  closeBrowsers: (list: { pid: number; started: string }[]) => Promise<void>;
  log: string;
}

export const ControlContext = createContext<Control | null>(null);

export function useControl(): Control {
  const c = useContext(ControlContext);
  if (!c) throw new Error('useControl outside ControlContext');
  return c;
}
