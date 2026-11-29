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
import { cropGlyph } from '../data/crops';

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

const MARKETS: { id: MarketTarget; label: string; hint: string }[] = [
  { id: 'eu_export', label: 'EU export', hint: 'EU residue limits (EFSA)' },
  { id: 'us_epa', label: 'US buyer', hint: 'US EPA tolerances' },
  { id: 'domestic', label: 'Local market', hint: 'Label waiting period only' },
  { id: 'organic_omri', label: 'Organic', hint: 'OMRI-listed inputs only' },
];

export function CoopHub({ userRecords }: Props) {
  const [targetMarket, setTargetMarket] = useState<MarketTarget>('eu_export');

  const userPlots = summarizePlots(userRecords);
  const userLots: CoopMemberLot[] = userPlots.map((p, idx) => ({
    id: `you-${idx}`,
    growerName: 'Your farm',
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

  function gate(lot: CoopMemberLot): { kind: 'cleared' | 'waiting' | 'held'; reason: string } {
    if (lot.daysRemaining > 0) {
      return {
        kind: 'waiting',
        reason: `Wait ${lot.daysRemaining} day${lot.daysRemaining === 1 ? '' : 's'}`,
      };
    }
    if (targetMarket === 'eu_export' && !lot.euExportEligible) {
      return { kind: 'held', reason: 'Held: not allowed in the EU' };
    }
    if (targetMarket === 'us_epa' && !lot.usEpaEligible) {
      return { kind: 'held', reason: 'Held: no US tolerance' };
    }
    if (targetMarket === 'organic_omri' && !lot.omriOrganicEligible) {
      return { kind: 'held', reason: 'Held: not organic' };
    }
    return { kind: 'cleared', reason: 'Cleared to load' };
  }

  const decided = allLots.map((l) => ({ lot: l, g: gate(l) }));
  const cleared = decided.filter((d) => d.g.kind === 'cleared');
  const clearedKg = cleared.reduce((s, d) => s + d.lot.estimatedKg, 0);
  const totalKg = allLots.reduce((s, l) => s + l.estimatedKg, 0);
  const held = decided.filter((d) => d.g.kind !== 'cleared');
  const market = MARKETS.find((m) => m.id === targetMarket)!;

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Co-op gate</h1>
          <p>
            Before a shared truck or export container is loaded, check every member's lot against
            the buyer's rules. One non-compliant lot can get a whole shipment rejected.
          </p>
        </div>
      </div>

      <section className="card">
        <div className="card-head" style={{ marginBottom: 12 }}>
          <div>
            <h2 className="card-title">
              <Truck size={18} /> Where is this load going?
            </h2>
            <p className="card-sub">{market.hint}</p>
          </div>
        </div>
        <div className="segmented" role="tablist" aria-label="Destination market">
          {MARKETS.map((m) => (
            <button
              key={m.id}
              type="button"
              role="tab"
              aria-selected={targetMarket === m.id}
              className={targetMarket === m.id ? 'active' : ''}
              onClick={() => setTargetMarket(m.id)}
            >
              {m.label}
            </button>
          ))}
        </div>
      </section>

      <div className="stat-grid">
        <div className="stat">
          <span>
            <Truck size={14} /> Ready to load
          </span>
          <strong className="text-safe">{(clearedKg / 1000).toFixed(1)} t</strong>
          <small>of {(totalKg / 1000).toFixed(1)} t across all lots</small>
        </div>
        <div className="stat">
          <span>
            <CheckCircle2 size={14} /> Lots cleared
          </span>
          <strong>
            {cleared.length}
            <span className="muted" style={{ display: 'inline', fontSize: '1rem' }}>
              {' '}
              / {allLots.length}
            </span>
          </strong>
          <small>for {market.label.toLowerCase()}</small>
        </div>
        <div className="stat">
          <span>
            <ShieldAlert size={14} /> Kept off the truck
          </span>
          <strong className={held.length > 0 ? 'text-alert' : 'text-safe'}>{held.length}</strong>
          <small>{held.length === 0 ? 'Every lot passes' : 'still waiting or not allowed'}</small>
        </div>
      </div>

      <section className="card">
        <div className="card-head">
          <div>
            <h2 className="card-title">
              <Users size={18} /> Member lots
            </h2>
            <p className="card-sub">
              Your plots come from your own diary. The other members are sample data for this demo.
            </p>
          </div>
        </div>
        <div className="lot-list">
          {decided.map(({ lot, g }) => (
            <div
              key={lot.id}
              className={`lot is-${g.kind} ${lot.isCurrentUser ? 'is-you' : ''}`}
            >
              <div className="lot-who">
                <strong>
                  {lot.growerName}{' '}
                  {!lot.isCurrentUser && <span className="sample-tag">Sample</span>}
                </strong>
                <span>
                  {cropGlyph(lot.crop)} {lot.plot} · {lot.crop} · {lot.estimatedKg.toLocaleString()} kg
                </span>
              </div>
              <div className="lot-detail">
                <span>
                  Last spray <b>{lot.lastProduct.split(' (')[0]}</b>
                </span>
                <span>
                  Safe from <b>{formatDisplayDate(lot.safeHarvestDate)}</b>
                </span>
                <span className="hash" title={lot.integrityHash}>
                  <Lock size={11} />
                  {lot.integrityHash.slice(0, 10)}
                </span>
              </div>
              <span
                className={`badge ${
                  g.kind === 'cleared' ? 'badge-safe' : g.kind === 'waiting' ? 'badge-wait' : 'badge-restricted'
                }`}
              >
                {g.kind === 'cleared' ? (
                  <CheckCircle2 size={13} />
                ) : g.kind === 'waiting' ? (
                  <Clock size={13} />
                ) : (
                  <ShieldAlert size={13} />
                )}
                {g.reason}
              </span>
            </div>
          ))}
        </div>
      </section>
    </>
  );
}
