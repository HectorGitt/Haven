import { useEffect, useState } from 'react';
import { Cloud, Printer, ShieldAlert, Lock, ScrollText, WifiOff, QrCode, RefreshCw } from 'lucide-react';
import type { InferenceRoute, RegionPack, SprayRecord } from '../types';
import { formatDisplayDate, summarizePlots } from '../engine/safetyMath';
import { generateBuyerComplianceSummary } from '../services/hybridAi';
import { getFirebaseRuntime } from '../services/firebase';
import {
  loadPublishedLots,
  lotDigest,
  plotKey,
  publishLotPassports,
  sha256Hex,
  type PublishedLot,
} from '../services/passport';
import { CropIcon } from './CropIcon';
import { RouteBadge } from './RouteBadge';
import { QrStamp } from './QrStamp';
import { MarketMark } from './MarketMark';

interface Props {
  records: SprayRecord[];
  region: RegionPack;
  isOnline: boolean;
}

export function BuyerReport({ records, region, isOnline }: Props) {
  const [farmName, setFarmName] = useState(region.defaultFarmName);
  const [generating, setGenerating] = useState(false);
  const [summaryResult, setSummaryResult] = useState<{
    summary: string;
    route: InferenceRoute;
    latencyMs: number;
  } | null>(null);

  useEffect(() => {
    setFarmName(region.defaultFarmName);
  }, [region.defaultFarmName]);

  const summaries = summarizePlots(records);
  const firebaseReady = getFirebaseRuntime().configured;
  const [ledgerDigest, setLedgerDigest] = useState('');
  const [currentDigests, setCurrentDigests] = useState<Record<string, string>>({});
  const [published, setPublished] = useState<Record<string, PublishedLot>>(() => loadPublishedLots());
  const [publishing, setPublishing] = useState(false);
  const [publishError, setPublishError] = useState<string | null>(null);

  // Real SHA-256 digests: one over the whole diary, one per plot (matches the published passport).
  useEffect(() => {
    let alive = true;
    void (async () => {
      const chain = records.map((r) => r.integrityHash).sort().join('|');
      const ledger = chain ? await sha256Hex(chain) : '';
      const perPlot: Record<string, string> = {};
      for (const s of summarizePlots(records)) {
        const key = plotKey(s.plot, s.crop);
        perPlot[key] = await lotDigest(records.filter((r) => plotKey(r.plot, r.crop) === key));
      }
      if (alive) {
        setLedgerDigest(ledger);
        setCurrentDigests(perPlot);
      }
    })();
    return () => {
      alive = false;
    };
  }, [records]);

  const publishedCount = summaries.filter((s) => published[plotKey(s.plot, s.crop)]).length;
  const staleCount = summaries.filter((s) => {
    const lot = published[plotKey(s.plot, s.crop)];
    const digest = currentDigests[plotKey(s.plot, s.crop)];
    return lot && digest && lot.integrityHash !== digest;
  }).length;

  async function handlePublish() {
    setPublishing(true);
    setPublishError(null);
    try {
      const lots = await publishLotPassports({
        summaries,
        records,
        farmName,
        region,
        buyerSummary: summaryResult?.summary,
      });
      setPublished(lots);
    } catch (err) {
      setPublishError(err instanceof Error ? err.message : String(err));
    } finally {
      setPublishing(false);
    }
  }
  const issued = new Date().toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

  async function handleGenerateSummary() {
    setGenerating(true);
    try {
      const res = await generateBuyerComplianceSummary(records, farmName);
      setSummaryResult(res);
    } finally {
      setGenerating(false);
    }
  }

  return (
    <>
      <div className="page-head no-print">
        <div>
          <h1>Harvest passport</h1>
          <p>
            A clean spray record to hand to a buyer, co-op or inspector. It shows when each plot
            became safe to harvest, with a fingerprint on every entry.
          </p>
        </div>
      </div>

      <section className="card no-print">
        <div className="passport-controls">
          <label className="field">
            <span>Farm or co-op name</span>
            <input
              className="input"
              type="text"
              value={farmName}
              onChange={(e) => setFarmName(e.target.value)}
            />
          </label>
          <button
            type="button"
            className="btn btn-cloud"
            disabled={generating || records.length === 0 || !isOnline}
            onClick={() => void handleGenerateSummary()}
            title={isOnline ? 'Cloud Gemini writes a short summary for the buyer' : 'Needs signal'}
          >
            <Cloud size={16} />
            {generating ? 'Writing summary…' : 'Add buyer summary'}
          </button>
          {firebaseReady && (
            <button
              type="button"
              className="btn btn-primary"
              disabled={publishing || records.length === 0 || !isOnline}
              onClick={() => void handlePublish()}
              title={isOnline ? 'Publish one QR code per plot that buyers can scan' : 'Needs signal'}
            >
              {publishedCount > 0 ? <RefreshCw size={16} /> : <QrCode size={16} />}
              {publishing
                ? 'Publishing…'
                : publishedCount > 0
                  ? 'Update QR codes'
                  : 'Make buyer QR codes'}
            </button>
          )}
          <button
            type="button"
            className="btn btn-secondary"
            disabled={records.length === 0}
            onClick={() => window.print()}
          >
            <Printer size={16} />
            Print or save PDF
          </button>
        </div>
        {publishError && (
          <p className="small text-alert publish-note">
            <ShieldAlert size={14} /> {publishError}
          </p>
        )}
        {!publishError && staleCount > 0 && (
          <p className="small text-wait publish-note">
            <RefreshCw size={14} /> {staleCount} plot{staleCount === 1 ? ' has' : 's have'} new
            sprays since you published. Update the QR codes so buyers see them.
          </p>
        )}
        {!isOnline && (
          <p className="small muted" style={{ marginTop: 10, display: 'flex', gap: 6, alignItems: 'center' }}>
            <WifiOff size={14} /> You are offline. The passport works fully offline; the written
            buyer summary needs signal.
          </p>
        )}
      </section>

      {records.length === 0 ? (
        <div className="empty">
          <span className="empty-art">
            <ScrollText size={26} />
          </span>
          <h3>No sprays logged yet</h3>
          <p>Log at least one spray and your harvest passport builds itself here.</p>
        </div>
      ) : (
        <article className="sheet">
          <header className="sheet-head">
            <div>
              <span className="eyebrow">
                Harvest passport · {region.standardName}
              </span>
              <h2 className="sheet-title">{farmName}</h2>
              <p className="sheet-meta">
                Issued {issued} · {records.length} confirmed spray
                {records.length === 1 ? '' : 's'} · {summaries.length} plot
                {summaries.length === 1 ? '' : 's'}
              </p>
              {ledgerDigest && (
                <p style={{ marginTop: 10 }}>
                  <span
                    className="hash"
                    title={`SHA-256 over every record fingerprint in this passport: ${ledgerDigest}`}
                  >
                    <Lock size={11} /> SHA-256 {ledgerDigest.slice(0, 16)}…
                  </span>
                </p>
              )}
            </div>
          </header>

          {summaryResult && (
            <div className="summary-box">
              <div className="summary-box-head">
                <strong>Summary for the buyer</strong>
                <RouteBadge route={summaryResult.route} latencyMs={summaryResult.latencyMs} compact />
              </div>
              <p>{summaryResult.summary}</p>
            </div>
          )}

          <section className="sheet-section">
            <h4>Plot status</h4>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Plot</th>
                    <th>Last spray</th>
                    <th>Safe to harvest from</th>
                    <th>Export</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {summaries.map((s) => (
                    <tr key={`${s.plot}-${s.crop}`}>
                      <td>
                        <strong>{s.plot}</strong>
                        <span className="sub">
                          <CropIcon crop={s.crop} /> {s.crop}
                        </span>
                      </td>
                      <td>
                        {s.latestRecord.productName.split(' (')[0]}
                        <span className="sub">{formatDisplayDate(s.latestRecord.sprayDate)}</span>
                      </td>
                      <td>
                        <strong>{formatDisplayDate(s.safeHarvestDate)}</strong>
                      </td>
                      <td>
                        <span className={`badge ${s.euExportEligible ? 'badge-safe' : 'badge-restricted'}`}>
                          EU <MarketMark ok={s.euExportEligible} />
                        </span>{' '}
                        <span className={`badge ${s.usEpaEligible ? 'badge-safe' : 'badge-restricted'}`}>
                          US <MarketMark ok={s.usEpaEligible} />
                        </span>
                      </td>
                      <td>
                        <span className={`badge badge-${s.status.toLowerCase()}`}>
                          {s.status === 'SAFE'
                            ? 'Ready'
                            : s.status === 'RESTRICTED'
                              ? `Alert · ${s.daysRemaining}d`
                              : `Wait ${s.daysRemaining}d`}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {publishedCount > 0 && (
            <section className="sheet-section">
              <h4>Crate labels · scan to check</h4>
              <div className="lot-labels">
                {summaries.map((s) => {
                  const lot = published[plotKey(s.plot, s.crop)];
                  if (!lot) return null;
                  return (
                    <div className="lot-label" key={lot.id}>
                      <QrStamp value={lot.url} size={96} />
                      <div className="lot-label-text">
                        <code>{lot.lotCode}</code>
                        <strong>
                          <CropIcon crop={s.crop} /> {s.plot}
                        </strong>
                        <span className="muted">Safe from {formatDisplayDate(s.safeHarvestDate)}</span>
                        <a href={lot.url} target="_blank" rel="noreferrer" className="no-print">
                          Open check page
                        </a>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {publishedCount === 0 && firebaseReady && (
            <div className="alert alert-info no-print" style={{ marginTop: 20 }}>
              <QrCode size={18} />
              <div className="alert-body">
                <strong>Add QR codes for your crates</strong>
                <span>
                  "Make buyer QR codes" publishes one code per plot. A buyer scans it and sees
                  whether that plot is safe to harvest today, with no app or sign-in.
                </span>
              </div>
            </div>
          )}

          <section className="sheet-section">
            <h4>Spray record</h4>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Plot</th>
                    <th>Active ingredient</th>
                    <th>Label wait / re-entry</th>
                    <th>Safe from</th>
                    <th>Fingerprint</th>
                  </tr>
                </thead>
                <tbody>
                  {records.map((r) => (
                    <tr key={r.id}>
                      <td>{formatDisplayDate(r.sprayDate)}</td>
                      <td>
                        {r.plot}
                        <span className="sub">{r.crop}</span>
                      </td>
                      <td>
                        {r.activeIngredient}
                        {r.restrictedWarning && (
                          <span className="sub text-alert" style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                            <ShieldAlert size={12} /> Export alert
                          </span>
                        )}
                      </td>
                      <td>
                        {r.phiDays} d / {r.reiHours} h
                      </td>
                      <td>
                        <strong>{formatDisplayDate(r.safeHarvestDate)}</strong>
                      </td>
                      <td>
                        <code>{r.integrityHash.slice(0, 12)}</code>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <p className="sheet-disclaimer">
            Haven records sprays that the grower has confirmed. It works out waiting periods (PHI),
            re-entry times (REI) and reference residue-limit flags with fixed rules. It never
            recommends products or rates. Always check the registered label in your country.
          </p>
        </article>
      )}
    </>
  );
}
