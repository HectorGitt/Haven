import { useState } from 'react';
import {
  Users,
  CheckCircle2,
  Clock,
  ShieldAlert,
  Truck,
  Lock,
} from 'lucide-react';
import type { CoopMemberLot, MarketTarget, SprayRecord } from '../types';
import { addDaysIso, formatDisplayDate, formatIsoDate, summarizePlots } from '../engine/safetyMath';
import { makeQuickSyncHash } from '../services/telemetry';

interface Props {
  userRecords: SprayRecord[];
}

function buildBaselineMemberLots(): CoopMemberLot[] {
  const today = formatIsoDate(new Date());
  return [
    {
      id: 'coop-m1',
      growerName: 'Maria Santos',
      farmCode: 'FARM-04',
      plot: 'Terrace 2',
      crop: 'tomato',
      estimatedKg: 4200,
      lastProduct: 'Amistar (azoxystrobin)',
      lastSprayDate: addDaysIso(today, -6),
      safeHarvestDate: addDaysIso(today, -5),
      daysRemaining: 0,
      status: 'SAFE',
      euExportEligible: true,
      usEpaEligible: true,
      omriOrganicEligible: false,
      integrityHash: makeQuickSyncHash('coop-m1'),
    },
    {
      id: 'coop-m2',
      growerName: 'Kofi Mensah',
      farmCode: 'FARM-09',
      plot: 'River Block',
      crop: 'tomato',
      estimatedKg: 3800,
      lastProduct: 'Dithane M-45 (mancozeb)',
      lastSprayDate: addDaysIso(today, -9),
      safeHarvestDate: addDaysIso(today, -4),
      daysRemaining: 0,
      status: 'SAFE',
      // Domestic PHI cleared, but Mancozeb is disqualified for EU export container!
      euExportEligible: false,
      usEpaEligible: true,
      omriOrganicEligible: false,
      integrityHash: makeQuickSyncHash('coop-m2'),
    },
    {
      id: 'coop-m3',
      growerName: 'Elena Vance',
      farmCode: 'FARM-12',
      plot: 'High Tunnel 3',
      crop: 'strawberry',
      estimatedKg: 2600,
      lastProduct: 'Entrust (spinosad)',
      lastSprayDate: addDaysIso(today, -4),
      safeHarvestDate: addDaysIso(today, -3),
      daysRemaining: 0,
      status: 'SAFE',
      euExportEligible: true,
      usEpaEligible: true,
      omriOrganicEligible: true,
      integrityHash: makeQuickSyncHash('coop-m3'),
    },
    {
      id: 'coop-m4',
      growerName: 'Ibrahim Musa',
      farmCode: 'FARM-19',
      plot: 'South Strip',
      crop: 'beans',
      estimatedKg: 3100,
      lastProduct: 'Karate Zeon (lambda-cyhalothrin)',
      lastSprayDate: addDaysIso(today, -5),
      safeHarvestDate: addDaysIso(today, 9),
      daysRemaining: 9,
      status: 'WAIT',
      euExportEligible: true,
      usEpaEligible: true,
      omriOrganicEligible: false,
      integrityHash: makeQuickSyncHash('coop-m4'),
    },
  ];
}

export function CoopHub({ userRecords }: Props) {
  const [targetMarket, setTargetMarket] = useState<MarketTarget>('eu_export');

  const userPlots = summarizePlots(userRecords);
  const userLots: CoopMemberLot[] = userPlots.map((p, idx) => ({
    id: `you-${idx}`,
    growerName: 'Your Farm (Live Synced)',
    farmCode: 'YOU-01',
    plot: p.plot,
    crop: p.crop,
    estimatedKg: 2400,
    lastProduct: p.latestRecord.productName,
    lastSprayDate: p.latestRecord.sprayDate,
    safeHarvestDate: p.safeHarvestDate,
    daysRemaining: p.daysRemaining,
    status: p.status,
    euExportEligible: p.euExportEligible,
    usEpaEligible: p.usEpaEligible,
    omriOrganicEligible: p.omriOrganicEligible,
    integrityHash: p.latestRecord.integrityHash,
    isCurrentUser: true,
  }));

  const allLots = [...userLots, ...buildBaselineMemberLots()];

  function checkMarketPass(lot: CoopMemberLot): {
    allowed: boolean;
    reason: string;
  } {
    if (lot.daysRemaining > 0) {
      return { allowed: false, reason: `PHI Wait (${lot.daysRemaining}d left)` };
    }
    if (targetMarket === 'eu_export' && !lot.euExportEligible) {
      return { allowed: false, reason: 'MRL Hold (EU Non-Approved Active)' };
    }
    if (targetMarket === 'us_epa' && !lot.usEpaEligible) {
      return { allowed: false, reason: 'MRL Hold (US EPA Zero Tolerance)' };
    }
    if (targetMarket === 'organic_omri' && !lot.omriOrganicEligible) {
      return { allowed: false, reason: 'Synthetic Input (Non-OMRI)' };
    }
    return { allowed: true, reason: 'Cleared to Load' };
  }

  const clearedKg = allLots
    .filter((l) => checkMarketPass(l).allowed)
    .reduce((s, l) => s + l.estimatedKg, 0);
  const heldLots = allLots.filter((l) => !checkMarketPass(l).allowed);

  return (
    <section className="card">
      <div className="card-header">
        <div>
          <h2>
            <Users size={18} className="inline-icon" /> Cooperative &amp; Packhouse Container Gatekeeper
          </h2>
          <p className="muted">
            Aggregates synced member spray diaries before loading a shared truck or export container—preventing a single MRL-noncompliant farm lot from contaminating an entire shipment.
          </p>
        </div>

        <label className="field" style={{ minWidth: '240px' }}>
          <span>Destination Buyer / Shipment Standard</span>
          <select
            value={targetMarket}
            onChange={(e) => setTargetMarket(e.target.value as MarketTarget)}
          >
            <option value="eu_export">EU Export Container (EFSA MRL)</option>
            <option value="us_epa">US Retail / Packhouse (EPA WPS)</option>
            <option value="domestic">Domestic Wholesale (PHI Cleared)</option>
            <option value="organic_omri">Certified Organic Lot (OMRI Only)</option>
          </select>
        </label>
      </div>

      <div className="benchmark-stats">
        <div className="stat-box">
          <span className="metric-label">
            <Truck size={13} /> Cleared Volume Ready to Load
          </span>
          <strong className="text-green">{(clearedKg / 1000).toFixed(1)} metric tons</strong>
        </div>
        <div className="stat-box">
          <span className="metric-label">Cleared Member Lots</span>
          <strong>
            {allLots.length - heldLots.length} / {allLots.length} lots
          </strong>
        </div>
        <div className="stat-box">
          <span className="metric-label">Quarantined / Held Lots</span>
          <strong className={heldLots.length > 0 ? 'text-amber' : 'text-green'}>
            {heldLots.length} lot{heldLots.length === 1 ? '' : 's'} blocked at gate
          </strong>
        </div>
      </div>

      <div className="table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th>Grower / Farm</th>
              <th>Block &amp; Crop</th>
              <th>Est. Lot</th>
              <th>Last Spray &amp; Safe Date</th>
              <th>Tamper Hash</th>
              <th>Gate Decision</th>
            </tr>
          </thead>
          <tbody>
            {allLots.map((lot) => {
              const gate = checkMarketPass(lot);
              return (
                <tr key={lot.id} className={lot.isCurrentUser ? 'row-highlight-user' : ''}>
                  <td>
                    <strong>{lot.growerName}</strong>
                    <div className="muted-sm">{lot.farmCode}</div>
                  </td>
                  <td>
                    <strong>{lot.plot}</strong>
                    <div className="muted-sm">{lot.crop}</div>
                  </td>
                  <td>{lot.estimatedKg.toLocaleString()} kg</td>
                  <td>
                    {lot.lastProduct}
                    <div className="muted-sm">
                      Safe from {formatDisplayDate(lot.safeHarvestDate)}
                    </div>
                  </td>
                  <td>
                    <span className="hash-chip" title={lot.integrityHash}>
                      <Lock size={11} />
                      {lot.integrityHash.slice(0, 13)}
                    </span>
                  </td>
                  <td>
                    {gate.allowed ? (
                      <span className="status-pill status-safe">
                        <CheckCircle2 size={13} />
                        {gate.reason}
                      </span>
                    ) : lot.daysRemaining > 0 ? (
                      <span className="status-pill status-wait">
                        <Clock size={13} />
                        {gate.reason}
                      </span>
                    ) : (
                      <span className="status-pill status-restricted">
                        <ShieldAlert size={13} />
                        {gate.reason}
                      </span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
