import type { InferenceRoute } from '../types';

interface Props {
  route: InferenceRoute;
  latencyMs?: number;
  compact?: boolean;
}

const CONFIG: Record<
  InferenceRoute,
  { full: string; compact: string; className: string; tip: string }
> = {
  ON_DEVICE_FIREBASE: {
    full: 'ON-DEVICE · GEMINI NANO',
    compact: 'ON-DEVICE',
    className: 'route-nano',
    tip: 'Ran locally on this device via Firebase AI Logic (PREFER_ON_DEVICE). Zero network bytes.',
  },
  ON_DEVICE_CHROME_API: {
    full: 'ON-DEVICE · CHROME NANO',
    compact: 'ON-DEVICE',
    className: 'route-nano',
    tip: "Ran locally via Chrome's built-in Prompt API. Zero network bytes.",
  },
  CLOUD_FIREBASE: {
    full: 'CLOUD · GEMINI',
    compact: 'CLOUD',
    className: 'route-cloud',
    tip: 'Escalated to Cloud Gemini through Firebase AI Logic.',
  },
  DETERMINISTIC_FALLBACK: {
    full: 'LOCAL RULES',
    compact: 'RULES',
    className: 'route-fallback',
    tip: 'Parsed offline with deterministic matching rules.',
  },
};

export function RouteBadge({ route, latencyMs, compact = false }: Props) {
  const item = CONFIG[route];
  return (
    <span className={`route-badge ${item.className}`} title={item.tip}>
      <span className="route-dot" aria-hidden="true" />
      <span>{compact ? item.compact : item.full}</span>
      {typeof latencyMs === 'number' && <span className="route-ms">{latencyMs}ms</span>}
    </span>
  );
}
