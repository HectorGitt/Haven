import { CloudUpload, CheckCircle2, X, AlertTriangle } from 'lucide-react';
import type { ProductEntry, QueuedEscalationItem } from '../types';
import { computeSafetyIntervals, formatDisplayDate } from '../engine/safetyMath';
import { CropIcon } from './CropIcon';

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
      <div className="card-head">
        <div>
          <h2 className="card-title">
            <CloudUpload size={18} /> Check {total} entr{total === 1 ? 'y' : 'ies'} from your offline notes
          </h2>
          <p className="card-sub">
            Cloud Gemini split these notes once you had signal. Only the entries you confirm go in
            your diary.
          </p>
        </div>
      </div>

      {awaiting.map((q) => (
        <div key={q.id} className="review-note">
          <p className="review-raw">“{q.rawInput}”</p>
          {q.labelNote && <p className="small muted review-label-note">{q.labelNote}</p>}
          <ul className="review-items">
            {(q.resolvedItems ?? []).map((item, idx) => {
              const prod = products.find((p) => p.id === item.matchedProductId) ?? null;
              const usable = Boolean(prod) && item.crop !== 'unknown';
              const math = usable ? computeSafetyIntervals(prod!, item.crop, item.sprayDate) : null;
              return (
                <li key={`${q.id}-${idx}`} className="review-item">
                  <div className="review-fields">
                    <strong>
                      {prod ? prod.commonBrands[0] : item.productText || 'Unknown product'} on{' '}
                      <CropIcon crop={item.crop} /> {item.crop}
                    </strong>
                    <span>
                      {item.plot} · sprayed {formatDisplayDate(item.sprayDate)}
                    </span>
                    {math ? (
                      <span className="review-safe">
                        Safe to harvest from {formatDisplayDate(math.safeHarvestDate)}
                      </span>
                    ) : (
                      <span className="review-warn">
                        <AlertTriangle size={13} /> Not in the label table, or the crop is unclear.
                        Log this one by hand.
                      </span>
                    )}
                  </div>
                  <div className="review-actions">
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost"
                      onClick={() => onDiscard(q.id, idx)}
                    >
                      <X size={14} /> Discard
                    </button>
                    {usable && (
                      <button
                        type="button"
                        className="btn btn-sm btn-primary"
                        onClick={() => void onConfirm(q.id, idx)}
                      >
                        <CheckCircle2 size={14} /> Confirm
                      </button>
                    )}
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
