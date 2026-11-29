import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  ShieldAlert,
  WifiOff,
  SearchX,
  Lock,
  Loader2,
} from 'lucide-react';
import { BrandMark } from './BrandMark';
import { cropGlyph } from '../data/crops';
import { diffDaysIso, formatDisplayDate, formatIsoDate } from '../engine/safetyMath';
import { fetchLotPassport, type FetchPassportResult } from '../services/passport';

interface Props {
  passportId: string;
}

/**
 * Public page a buyer lands on after scanning a crate QR. Read-only, no sign-in.
 * The verdict is recomputed for today from the stored safe date, so an old label
 * never shows a stale "wait" or a premature "ready".
 */
export function VerifyPage({ passportId }: Props) {
  const [result, setResult] = useState<FetchPassportResult | null>(null);

  useEffect(() => {
    let alive = true;
    void fetchLotPassport(passportId).then((r) => alive && setResult(r));
    return () => {
      alive = false;
    };
  }, [passportId]);

  useEffect(() => {
    if (result?.kind === 'found') {
      document.title = `${result.passport.lotCode} · Haven harvest passport`;
    }
  }, [result]);

  return (
    <div className="verify">
      <header className="verify-top">
        <a className="brand" href="/">
          <BrandMark />
          <span className="brand-name">Haven</span>
        </a>
        <span className="badge badge-neutral">Harvest passport check</span>
      </header>
      <main className="verify-main">{renderBody(result, passportId)}</main>
    </div>
  );
}

function renderBody(result: FetchPassportResult | null, passportId: string) {
  if (!result) {
    return (
      <div className="empty">
        <span className="empty-art">
          <Loader2 size={24} className="spin" />
        </span>
        <p>Looking up this passport…</p>
      </div>
    );
  }

  if (result.kind !== 'found') {
    const copy = {
      offline: {
        icon: <WifiOff size={24} />,
        title: 'No signal',
        body: 'This check needs a connection. Try again when you have signal.',
      },
      missing: {
        icon: <SearchX size={24} />,
        title: 'Passport not found',
        body: `No harvest passport matches code ${passportId}. Check the label, or ask the grower to publish it again.`,
      },
      unconfigured: {
        icon: <SearchX size={24} />,
        title: 'Checking is not set up',
        body: 'This copy of Haven is not connected to a passport registry.',
      },
      error: {
        icon: <ShieldAlert size={24} />,
        title: 'Could not check this passport',
        body: result.kind === 'error' ? result.message : '',
      },
    }[result.kind];
    return (
      <div className="empty">
        <span className="empty-art">{copy.icon}</span>
        <h3>{copy.title}</h3>
        <p>{copy.body}</p>
      </div>
    );
  }

  const p = result.passport;
  const today = formatIsoDate(new Date());
  const daysLeft = Math.max(0, diffDaysIso(today, p.safeHarvestDate));
  const ready = daysLeft === 0;
  // The label wait can be over while the lot is still barred from some export markets. A
  // buyer scanning a crate must not see a plain green "safe" above a red export alert.
  const exportHeld = Boolean(p.restrictedWarning) || !p.euExportEligible || !p.usEpaEligible;
  const tone = ready && !exportHeld ? 'safe' : 'wait';
  const heldMarkets = [!p.euExportEligible && 'EU', !p.usEpaEligible && 'US'].filter(Boolean).join(' and ');

  return (
    <>
      <section className={`verify-verdict ${tone}`}>
        {!ready ? <Clock size={30} /> : exportHeld ? <ShieldAlert size={30} /> : <CheckCircle2 size={30} />}
        <div>
          <span className="eyebrow">
            {cropGlyph(p.crop)} {p.crop} · {p.plot}
          </span>
          <h1>
            {!ready
              ? 'Not safe to harvest yet'
              : exportHeld
                ? 'Label wait over · export restricted'
                : 'Safe to harvest'}
          </h1>
          <p>
            {!ready
              ? `Wait ${daysLeft} more day${daysLeft === 1 ? '' : 's'}, until ${formatDisplayDate(p.safeHarvestDate)}.`
              : exportHeld
                ? `The label waiting period ended on ${formatDisplayDate(p.safeHarvestDate)}, but this lot can't go to ${heldMarkets || 'every export market'}. Check the alert below.`
                : `The label waiting period ended on ${formatDisplayDate(p.safeHarvestDate)}.`}
          </p>
        </div>
      </section>

      {p.restrictedWarning && (
        <div className="alert alert-danger">
          <ShieldAlert size={18} />
          <div className="alert-body">
            <strong>Export alert</strong>
            <span>{p.restrictedWarning}</span>
          </div>
        </div>
      )}

      <section className="card verify-card">
        <div className="verify-farm">
          <div>
            <span className="small muted">Grown by</span>
            <h2>{p.farmName}</h2>
          </div>
          <code className="verify-lot">{p.lotCode}</code>
        </div>

        <dl className="verify-facts">
          <div>
            <dt>Last spray</dt>
            <dd>
              {p.productName.split(' (')[0]}
              <span>
                {p.activeIngredient} · {formatDisplayDate(p.lastSprayDate)}
              </span>
            </dd>
          </div>
          <div>
            <dt>Label wait / re-entry</dt>
            <dd>
              {p.phiDays} days / {p.reiHours} h
              <span>From the product label, not from AI</span>
            </dd>
          </div>
          <div>
            <dt>Sprays on record</dt>
            <dd>
              {p.recordCount}
              <span>Each confirmed by the grower</span>
            </dd>
          </div>
          <div>
            <dt>Markets</dt>
            <dd className="verify-markets">
              <span className={`badge ${p.euExportEligible ? 'badge-safe' : 'badge-restricted'}`}>
                EU {p.euExportEligible ? '✓' : '✗'}
              </span>
              <span className={`badge ${p.usEpaEligible ? 'badge-safe' : 'badge-restricted'}`}>
                US {p.usEpaEligible ? '✓' : '✗'}
              </span>
              {p.omriOrganicEligible && <span className="badge badge-organic">Organic inputs</span>}
            </dd>
          </div>
        </dl>

        {p.summary && (
          <div className="summary-box">
            <div className="summary-box-head">
              <strong>Grower's note for buyers</strong>
            </div>
            <p>{p.summary}</p>
          </div>
        )}

        <p className="verify-foot">
          <span className="hash" title="SHA-256 over the fingerprints of every spray record for this plot">
            <Lock size={11} /> {p.integrityHash.slice(0, 16)}…
          </span>
          <span className="small muted">
            {p.standardName} · updated {formatDisplayDate(p.updatedAt.slice(0, 10))}
          </span>
        </p>
      </section>

      <p className="sheet-disclaimer">
        This passport shows sprays the grower logged and confirmed in Haven. Safe dates come from
        each product's registered label waiting period. Haven does not test produce for residues.
      </p>
    </>
  );
}
