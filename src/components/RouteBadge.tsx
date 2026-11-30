import { Cpu, Cloud, ShieldCheck } from 'lucide-react';
import type { InferenceRoute } from '../types';

interface Props {
  route: InferenceRoute;
  latencyMs?: number;
  compact?: boolean;
}

const CONFIG: Record<
  InferenceRoute,
  { full: string; compact: string; className: string; icon: typeof Cpu; tip: string }
> = {
  ON_DEVICE_FIREBASE: {
    full: 'On-device · Gemini Nano via Firebase AI Logic',
    compact: 'On-device',
    className: 'route-nano',
    icon: Cpu,
    tip: 'Ran on this device with Gemini Nano (Firebase AI Logic, PREFER_ON_DEVICE). Nothing left the phone.',
  },
  ON_DEVICE_CHROME_API: {
    full: 'On-device · Gemini Nano (Chrome)',
    compact: 'On-device',
    className: 'route-nano',
    icon: Cpu,
    tip: "Ran on this device through Chrome's built-in Prompt API. Nothing left the device.",
  },
  CLOUD_FIREBASE: {
    full: 'Cloud · Gemini via Firebase AI Logic',
    compact: 'Cloud',
    className: 'route-cloud',
    icon: Cloud,
    tip: 'Sent to Cloud Gemini through Firebase AI Logic for a harder note or a longer task.',
  },
  DETERMINISTIC_FALLBACK: {
    full: 'Safety-net draft (no model)',
    compact: 'Safety net',
    className: 'route-fallback',
    icon: ShieldCheck,
    tip: 'No AI model was available, so plain matching made a draft; harder notes wait for Cloud Gemini.',
  },
};

export function RouteBadge({ route, latencyMs, compact = false }: Props) {
  const item = CONFIG[route];
  const Icon = item.icon;
  return (
    <span className={`route-badge ${item.className}`} title={item.tip}>
      <Icon size={13} />
      <span>{compact ? item.compact : item.full}</span>
      {typeof latencyMs === 'number' && <span className="route-ms">{latencyMs} ms</span>}
    </span>
  );
}
