import { Cpu, Cloud, ShieldCheck } from 'lucide-react';
import type { InferenceRoute } from '../types';

interface Props {
  route: InferenceRoute;
  latencyMs?: number;
  compact?: boolean;
}

export function RouteBadge({ route, latencyMs, compact = false }: Props) {
  const config: Record<
    InferenceRoute,
    { label: string; className: string; icon: typeof Cpu }
  > = {
    ON_DEVICE_FIREBASE: {
      label: compact ? 'On-Device (Nano)' : 'ON-DEVICE • GEMINI NANO (FIREBASE)',
      className: 'route-badge route-nano',
      icon: Cpu,
    },
    ON_DEVICE_CHROME_API: {
      label: compact ? 'On-Device (Chrome)' : 'ON-DEVICE • GEMINI NANO (CHROME)',
      className: 'route-badge route-nano',
      icon: Cpu,
    },
    CLOUD_FIREBASE: {
      label: compact ? 'Cloud Gemini' : 'CLOUD ESCALATION • GEMINI',
      className: 'route-badge route-cloud',
      icon: Cloud,
    },
    DETERMINISTIC_FALLBACK: {
      label: compact ? 'Local Fallback' : 'OFFLINE • DETERMINISTIC ENGINE',
      className: 'route-badge route-fallback',
      icon: ShieldCheck,
    },
  };

  const item = config[route];
  const Icon = item.icon;

  return (
    <span className={item.className}>
      <Icon size={13} />
      <span>{item.label}</span>
      {typeof latencyMs === 'number' && <span className="route-ms">{latencyMs}ms</span>}
    </span>
  );
}
