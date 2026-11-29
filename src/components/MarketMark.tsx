import { Check, X } from 'lucide-react';

/** Allowed / not allowed in a market, as an icon rather than a ✓ / ✗ character. */
export function MarketMark({ ok }: { ok: boolean }) {
  const Icon = ok ? Check : X;
  return (
    <Icon
      size={12}
      strokeWidth={3}
      className="market-mark"
      role="img"
      aria-label={ok ? 'allowed' : 'not allowed'}
    />
  );
}
