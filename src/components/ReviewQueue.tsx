import { CloudUpload, CheckCircle2, XCircle, AlertTriangle } from 'lucide-react';
import type { ProductEntry, QueuedEscalationItem } from '../types';
import { computeSafetyIntervals, formatDisplayDate } from '../engine/safetyMath';

interface Props {
  queue: QueuedEscalationItem[];
  products: ProductEntry[];
  onConfirm: (queueId: string, index: number) => Promise<void>;
  onDiscard: (queueId: string, index: number) => void;
}

/**
 * Notes logged offline and split by Cloud Gemini once signal returned.
 * Nothing is added to the diary until the grower confirms each entry.
 */
export function ReviewQueue({ queue, products, onConfirm, onDiscard }: Props) {
  const awaiting = queue.filter(
    (q) => q.status === 'awaiting_review' && (q.resolvedItems?.length ?? 0) > 0
  );
  if (awaiting.length === 0) return null;

  const total = awaiting.reduce((n, q) => n + (q.resolvedItems?.length ?? 0), 0);

  return (
    <section className="card review-queue">
      <div className="card-header">
        <div>
          <h2>
            <CloudUpload size={18} /> Review cloud-audited entries ({total})
          </h2>
          <p className="muted">
            Cloud Gemini split your offline notes into separate records. Check each one. Only the
            entries you confirm are added to your diary.
          </p>
        </div>
      </div>

      {awaiting.map((q) => (
        <div key={q.id} className="review-note">
          <p className="review-raw">
            <span className="muted-sm">Your note:</span> “{q.rawInput}”
          </p>
          <ul className="review-items">
            {(q.resolvedItems ?? []).map((item, idx) => {
              const prod = products.find((p) => p.id === item.matchedProductId) ?? null;
              const usable = Boolean(prod) && item.crop !== 'unknown';
              const math = usable ? computeSafetyIntervals(prod!, item.crop, item.sprayDate) : null;
              return (
                <li key={`${q.id}-${idx}`} className="review-item">
                  <div className="review-fields">
                    <strong>{prod ? prod.commonBrands[0] : item.productText || 'Unknown product'}</strong>
                    <span>
                      {item.crop} • {item.plot} • sprayed {formatDisplayDate(item.sprayDate)}
                    </span>
                    {math ? (
                      <span className="muted-sm">
                        Safe to harvest from {formatDisplayDate(math.safeHarvestDate)} (
                        {math.phiDays}-day label PHI)
                      </span>
                    ) : (
                      <span className="review-warn">
                        <AlertTriangle size={13} /> Not in the product table or crop unclear. Log
                        this one by hand.
                      </span>
                    )}
                  </div>
                  <div className="review-actions">
                    {usable && (
                      <button
                        type="button"
                        className="btn btn-sm btn-primary"
                        onClick={() => void onConfirm(q.id, idx)}
                      >
                        <CheckCircle2 size={14} /> Confirm &amp; save
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost"
                      onClick={() => onDiscard(q.id, idx)}
                    >
                      <XCircle size={14} /> Discard
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </section>
  );
}
