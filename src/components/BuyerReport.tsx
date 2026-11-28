import { useEffect, useState } from 'react';
import { Cloud, Printer, ShieldAlert, Lock, ScrollText, WifiOff } from 'lucide-react';
import type { InferenceRoute, RegionPack, SprayRecord } from '../types';
import { formatDisplayDate, summarizePlots } from '../engine/safetyMath';
import { generateBuyerComplianceSummary } from '../services/hybridAi';
import { makeQuickSyncHash } from '../services/telemetry';
import { cropGlyph } from '../data/crops';
import { RouteBadge } from './RouteBadge';
import { QrStamp } from './QrStamp';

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
  const chainSeed = records.map((r) => r.integrityHash).join('|') || farmName;
  const passportChainHash = makeQuickSyncHash(chainSeed);
  const lotCode = `HVN-${passportChainHash.slice(-6).toUpperCase()}`;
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
              <p style={{ marginTop: 10 }}>
                <span className="hash" title="Digest of every record fingerprint in this passport">
                  <Lock size={11} /> Ledger digest {passportChainHash}
                </span>
              </p>
            </div>
            <div className="sheet-seal">
              <QrStamp seed={passportChainHash} lotCode={lotCode} />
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
                          {cropGlyph(s.crop)} {s.crop}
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
                          EU {s.euExportEligible ? '✓' : '✗'}
                        </span>{' '}
                        <span className={`badge ${s.usEpaEligible ? 'badge-safe' : 'badge-restricted'}`}>
                          US {s.usEpaEligible ? '✓' : '✗'}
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
