import type { RunState } from '../../shared/run-state';

export type PageId = 'overview' | 'live' | 'explorer' | 'failures' | 'history' | 'signoff' | 'config' | 'rundetails' | 'runsettings' | 'phone' | 'terminal' | 'code' | 'environment' | 'setup' | 'install' | 'settings' | 'about';

export interface PageProps {
  state: RunState;
  /** Id of the run, for artifact and report URLs. */
  runId: string;
  /** Current run time (replay clock or wall clock). */
  now: number;
  openTest: (testId: string) => void;
  go: (page: PageId, param?: string) => void;
  param?: string;
}
