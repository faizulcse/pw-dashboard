/**
 * Small marks for the browser and the kind of device a project runs on (Live
 * Execution's Browser / device column). Simplified drawings, readable at 16 px.
 */
import { Monitor, Smartphone, Tablet } from 'lucide-react';
import { useId } from 'react';

export type BrowserKind = 'chrome' | 'edge' | 'chromium' | 'firefox' | 'webkit';
export type DeviceKind = 'desktop' | 'mobile' | 'tablet';

/** A pie slice of the 24×24 circle from angle a to b (degrees, clockwise from 3 o'clock). */
function slice(a: number, b: number, r = 11): string {
  const p = (deg: number) => {
    const t = (deg * Math.PI) / 180;
    return `${(12 + r * Math.cos(t)).toFixed(3)} ${(12 + r * Math.sin(t)).toFixed(3)}`;
  };
  return `M12 12 L${p(a)} A${r} ${r} 0 0 1 ${p(b)} Z`;
}

function ChromeMark({ colors, center }: { colors: [string, string, string]; center: string }) {
  return (
    <>
      <path d={slice(210, 330)} fill={colors[0]} />
      <path d={slice(330, 450)} fill={colors[1]} />
      <path d={slice(90, 210)} fill={colors[2]} />
      <circle cx="12" cy="12" r="5.6" fill="#fff" />
      <circle cx="12" cy="12" r="4.3" fill={center} />
    </>
  );
}

export function BrowserIcon({ kind, size = 16, className }: { kind: BrowserKind; size?: number; className?: string }) {
  const id = useId().replace(/:/g, '');
  const label = { chrome: 'Chrome', edge: 'Edge', chromium: 'Chromium', firefox: 'Firefox', webkit: 'WebKit' }[kind];
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" role="img" aria-label={label} className={className}>
      {kind === 'chrome' && <ChromeMark colors={['#EA4335', '#FBBC04', '#34A853']} center="#4285F4" />}
      {kind === 'chromium' && <ChromeMark colors={['#1A73E8', '#8AB4F8', '#4C8BF5']} center="#1A73E8" />}
      {kind === 'edge' && (
        <>
          <defs>
            <linearGradient id={`${id}e`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor="#35C1F1" />
              <stop offset="0.55" stopColor="#1B9DE2" />
              <stop offset="1" stopColor="#0C59A4" />
            </linearGradient>
            <linearGradient id={`${id}g`} x1="0" y1="1" x2="1" y2="0">
              <stop offset="0" stopColor="#1B9DE2" />
              <stop offset="1" stopColor="#54D17A" />
            </linearGradient>
          </defs>
          <circle cx="12" cy="12" r="11" fill={`url(#${id}e)`} />
          <path d="M5 15.5c1.2 3.4 4.6 5.6 8.3 5.1 3.3-.4 5.9-2.7 6.6-5.6-1.6 1.6-4.4 2.4-7 1.8-2.4-.6-3.6-2.4-3.3-4.2.3-1.6 2-2.6 4-2.4 1.6.2 2.8 1.1 3.3 2.3.6-3.4-2.4-6.2-6.2-6.2C7 6.3 4 9.8 5 15.5Z" fill={`url(#${id}g)`} />
          <ellipse cx="13.2" cy="12.4" rx="3.4" ry="2.2" fill="#fff" opacity="0.9" />
        </>
      )}
      {kind === 'firefox' && (
        <>
          <defs>
            <radialGradient id={`${id}f`} cx="0.7" cy="0.2" r="1">
              <stop offset="0" stopColor="#FFE226" />
              <stop offset="0.35" stopColor="#FF9A1F" />
              <stop offset="0.75" stopColor="#F4364C" />
              <stop offset="1" stopColor="#C21E78" />
            </radialGradient>
          </defs>
          <circle cx="12" cy="12" r="11" fill={`url(#${id}f)`} />
          <circle cx="11.2" cy="13" r="6.4" fill="#7542E5" />
          <path d="M4.6 9.2c1.6-3.3 5.2-5 8.6-4.2-2.4.6-4 2.6-4.1 4.8-1.6-.6-3.2-.8-4.5-.6Z" fill="#FFBD4F" />
        </>
      )}
      {kind === 'webkit' && (
        <>
          <defs>
            <linearGradient id={`${id}w`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#2BC0F5" />
              <stop offset="1" stopColor="#1371E6" />
            </linearGradient>
          </defs>
          <circle cx="12" cy="12" r="11" fill={`url(#${id}w)`} />
          <circle cx="12" cy="12" r="8.6" fill="none" stroke="#fff" strokeOpacity="0.55" strokeWidth="0.8" strokeDasharray="0.8 1.45" />
          <path d="M17.2 6.8 12.9 12.9 11.1 11.1Z" fill="#FF3B30" />
          <path d="M6.8 17.2 11.1 11.1 12.9 12.9Z" fill="#fff" />
        </>
      )}
    </svg>
  );
}

export function DeviceIcon({ kind, size = 13, className }: { kind: DeviceKind; size?: number; className?: string }) {
  const Icon = kind === 'mobile' ? Smartphone : kind === 'tablet' ? Tablet : Monitor;
  return <Icon size={size} className={className} aria-label={kind === 'mobile' ? 'Phone' : kind === 'tablet' ? 'Tablet' : 'Desktop'} />;
}
