import {
  Ban,
  CircleCheck,
  CircleDashed,
  CircleMinus,
  CircleX,
  Clock,
  Loader,
  OctagonPause,
  RotateCw,
  TriangleAlert,
  type LucideIcon,
} from 'lucide-react';
import type { LiveStatus, RunPhase } from '../../shared/run-state';

export interface StatusMeta {
  label: string;
  color: string;
  icon: LucideIcon;
}

export const STATUS: Record<LiveStatus, StatusMeta> = {
  passed: { label: 'Passed', color: 'var(--st-passed)', icon: CircleCheck },
  flaky: { label: 'Flaky', color: 'var(--st-flaky)', icon: TriangleAlert },
  running: { label: 'Running', color: 'var(--st-running)', icon: Loader },
  retrying: { label: 'Retry queued', color: 'var(--st-running)', icon: RotateCw },
  timedOut: { label: 'Timed out', color: 'var(--st-timedOut)', icon: Clock },
  interrupted: { label: 'Interrupted', color: 'var(--st-interrupted)', icon: OctagonPause },
  failed: { label: 'Failed', color: 'var(--st-failed)', icon: CircleX },
  skipped: { label: 'Skipped', color: 'var(--st-skipped)', icon: CircleMinus },
  pending: { label: 'Pending', color: 'var(--st-pending)', icon: CircleDashed },
  notRun: { label: 'Not run', color: 'var(--st-pending)', icon: Ban },
};

export const RUN_PHASE: Record<RunPhase, StatusMeta> = {
  running: { label: 'Running', color: 'var(--st-running)', icon: Loader },
  passed: { label: 'Passed', color: 'var(--st-passed)', icon: CircleCheck },
  failed: { label: 'Failed', color: 'var(--st-failed)', icon: CircleX },
  timedout: { label: 'Timed out', color: 'var(--st-timedOut)', icon: Clock },
  interrupted: { label: 'Stopped', color: 'var(--st-interrupted)', icon: OctagonPause },
  incomplete: { label: 'Incomplete', color: 'var(--st-skipped)', icon: CircleDashed },
  killed: { label: 'Stopped (killed)', color: 'var(--st-interrupted)', icon: OctagonPause },
  crashed: { label: 'Crashed', color: 'var(--st-failed)', icon: TriangleAlert },
};
