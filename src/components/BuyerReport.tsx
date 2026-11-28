import { useEffect, useState } from 'react';
import { Cloud, Printer, ShieldAlert, Lock } from 'lucide-react';
import type { InferenceRoute, RegionPack, SprayRecord } from '../types';
import { formatDisplayDate, summarizePlots } from '../engine/safetyMath';
import { generateBuyerComplianceSummary } from '../services/hybridAi';
import { makeQuickSyncHash } from '../services/telemetry';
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
    <section className="card report-card">
      <div className="card-header no-print">
        <div>
          <h2>QR Harvest Passport &amp; Buyer Audit Certificate</h2>
          <p className="muted">
            Cloud Escalation feature: generates an executive food-safety summary and SHA-256 QR Harvest Passport for GlobalG.A.P., cooperative buyers, and export inspectors.
          </p>
        </div>
        <div className="report-actions">
          <button
            type="button"
            className="btn btn-cloud"
            disabled={generating || records.length === 0}
            onClick={() => void handleGenerateSummary()}
          >
            <Cloud size={15} />
            {generating ? 'Generating...' : 'Generate Cloud Summary'}
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            disabled={records.length === 0}
            onClick={() => window.print()}
          >
            <Printer size={15} />
            Print / Export PDF
          </button>
        </div>
      </div>

      <div className="report-farm-row no-print">
        <label className="field">
          <span>Farm / Ranch / Cooperative Name</span>
          <input
            type="text"
            value={farmName}
            onChange={(e) => setFarmName(e.target.value)}
          />
        </label>
        {!isOnline && (
          <p className="muted-sm">
            Currently offline — QR Passport &amp; SHA-256 verification work 100% offline; Cloud Gemini narrative activates when online.
          </p>
        )}
      </div>

      {records.length === 0 ? (
        <div className="empty-state">
          <p>Log at least one spray record in the Diary tab to generate a verifiable QR Harvest Passport.</p>
        </div>
      ) : (
        <div className="printable-sheet">
          <div className="sheet-header">
            <div>
              <span className="sheet-eyebrow">
                HAVEN • {region.shortBadge.toUpperCase()} LOT PASSPORT ({lotCode})
              </span>
              <h3>{farmName}</h3>
              <p className="muted-sm">
                Standard: {region.standardName} • Generated{' '}
                {new Date().toLocaleDateString('en-GB', {
                  day: 'numeric',
                  month: 'short',
                  year: 'numeric',
                })}{' '}
                • {records.length} SHA-256 signed application(s)
              </p>
              <div style={{ marginTop: '0.35rem' }}>
                <span className="hash-chip">
                  <Lock size={11} /> Ledger Digest: {passportChainHash}
                </span>
              </div>
            </div>
            <QrStamp seed={passportChainHash} lotCode={lotCode} />
          </div>

          {summaryResult && (
            <div className="summary-box">
              <div className="qa-answer-header">
                <strong>Executive Compliance Summary</strong>
                <RouteBadge route={summaryResult.route} latencyMs={summaryResult.latencyMs} compact />
              </div>
              <p>{summaryResult.summary}</p>
            </div>
          )}

          <h4>Block / Plot Readiness &amp; Destination MRL Snapshot</h4>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Block / Plot</th>
                  <th>Crop</th>
                  <th>Last Product</th>
                  <th>Safe Harvest Date</th>
                  <th>EU / US Export MRL</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {summaries.map((s) => (
                  <tr key={`${s.plot}-${s.crop}`}>
                    <td><strong>{s.plot}</strong></td>
                    <td>{s.crop}</td>
                    <td>{s.latestRecord.productName}</td>
                    <td>{formatDisplayDate(s.safeHarvestDate)}</td>
                    <td>
                      <span className={`mrl-chip ${s.euExportEligible ? 'mrl-ok' : 'mrl-hold'}`}>
                        {s.euExportEligible ? 'EU OK' : 'EU Hold'}
                      </span>{' '}
                      <span className={`mrl-chip ${s.usEpaEligible ? 'mrl-ok' : 'mrl-hold'}`}>
                        {s.usEpaEligible ? 'US OK' : 'US Hold'}
                      </span>
                    </td>
                    <td>
                      <span className={`status-pill status-${s.status.toLowerCase()}`}>
                        {s.status === 'SAFE'
                          ? 'READY FOR HARVEST'
                          : s.status === 'RESTRICTED'
                            ? `MRL ALERT (WAIT ${s.daysRemaining}d)`
                            : `WAIT ${s.daysRemaining}d`}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <h4 style={{ marginTop: '1.25rem' }}>Signed Chronological Application Log</h4>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Spray Date</th>
                  <th>Block / Crop</th>
                  <th>Active Ingredient</th>
                  <th>Label PHI / REI</th>
                  <th>Safe From</th>
                  <th>Record Hash</th>
                </tr>
              </thead>
              <tbody>
                {records.map((r) => (
                  <tr key={r.id}>
                    <td>{formatDisplayDate(r.sprayDate)}</td>
                    <td>{r.plot} ({r.crop})</td>
                    <td>
                      {r.activeIngredient}
                      {r.restrictedWarning && (
                        <div className="text-red-sm">
                          <ShieldAlert size={12} /> Export MRL / Regulatory alert
                        </div>
                      )}
                    </td>
                    <td>{r.phiDays}d / {r.reiHours}h</td>
                    <td><strong>{formatDisplayDate(r.safeHarvestDate)}</strong></td>
                    <td><code>{r.integrityHash.slice(0, 13)}</code></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <p className="sheet-disclaimer">
            Disclaimer: Haven records grower-confirmed spray applications and computes Pre-Harvest Intervals (PHI), Re-Entry Intervals (REI), and reference Maximum Residue Limit (MRL) flags deterministically. It never recommends pesticides or application rates. Always verify against the registered physical product label in your jurisdiction.
          </p>
        </div>
      )}
    </section>
  );
}
