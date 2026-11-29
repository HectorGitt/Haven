import { useEffect, useState } from 'react';
import { Trash2, ChevronRight } from 'lucide-react';
import type {
  InferenceRoute,
  PlotSafetySummary,
  ProductEntry,
  SprayRecord,
} from '../types';
import { formatDisplayDate, formatIsoDate, summarizePlots } from '../engine/safetyMath';
import { answerHarvestQuestionHybrid } from '../services/hybridAi';
import { cropCode } from '../data/crops';
import { RouteBadge } from './RouteBadge';
import { FarmYardGrid, HarvestCalendarView, formatReiCountdown } from './FarmYardView';

interface Props {
  records: SprayRecord[];
  products: ProductEntry[];
  reviewCount: number;
  onLog: () => void;
  onReview: () => void;
  onLoadDemoData: () => void;
  onDeleteRecord: (id: string) => Promise<void>;
}

type PlotViewMode = 'cards' | 'yard' | 'calendar';

function formatLedgerToday(): string {
  return new Date()
    .toLocaleDateString('en-GB', {
      weekday: 'short',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    })
    .toUpperCase();
}

export function FarmHome({
  records,
  products,
  reviewCount,
  onLog,
  onReview,
  onLoadDemoData,
  onDeleteRecord,
}: Props) {
  const [, setTick] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => setTick((n) => n + 1), 30_000);
    return () => window.clearInterval(id);
  }, []);

  const plots = summarizePlots(records, formatIsoDate(new Date()), products);
  const ready = plots.filter((p) => p.status === 'SAFE');
  const waiting = plots.filter((p) => p.status !== 'SAFE');
  const alerts = plots.filter((p) => p.restrictedWarning || p.repeatWarning);
  const activeReiPlots = plots.filter((p) => !p.reentrySafe);
  const next = [...waiting].sort((a, b) => a.safeHarvestDate.localeCompare(b.safeHarvestDate))[0];

  const [viewMode, setViewMode] = useState<PlotViewMode>('cards');
  const [showAll, setShowAll] = useState(false);
  const visibleRecords = showAll ? records : records.slice(0, 6);

  return (
    <>
      <section className="masthead">
        <div className="masthead-main">
          <p className="masthead-dateline">{formatLedgerToday()} · FIELD HARVEST LEDGER</p>
          {plots.length === 0 ? (
            <>
              <h1 className="masthead-headline">
                Pre-harvest interval &amp; residue ledger.
              </h1>
              <p className="masthead-sub">
                Record field applications in plain words—online or offline. Every safe-harvest date
                is computed deterministically from registered product labels.
              </p>
            </>
          ) : ready.length === plots.length ? (
            <h1 className="masthead-headline">
              All {plots.length} {plots.length === 1 ? 'block is' : 'blocks are'} cleared for harvest.
            </h1>
          ) : ready.length > 0 ? (
            <h1 className="masthead-headline">
              {ready.length} of {plots.length} blocks cleared for harvest today.
            </h1>
          ) : (
            <h1 className="masthead-headline">
              No blocks cleared today. Earliest clearance: {formatDisplayDate(next!.safeHarvestDate)}.
            </h1>
          )}

          <div className="masthead-actions">
            <button type="button" className="btn btn-primary" onClick={onLog}>
              + Log application
            </button>
            {records.length === 0 && (
              <button type="button" className="btn btn-secondary" onClick={onLoadDemoData}>
                Load 3 sample blocks
              </button>
            )}
          </div>
        </div>

        {plots.length > 0 && (
          <dl className="masthead-kpis">
            <div>
              <dt>Cleared today</dt>
              <dd className="text-safe">{ready.length}</dd>
            </div>
            <div>
              <dt>In waiting window</dt>
              <dd className={waiting.length > 0 ? 'text-wait' : ''}>{waiting.length}</dd>
            </div>
            <div>
              <dt>MRL / stack flags</dt>
              <dd className={alerts.length > 0 ? 'text-alert' : ''}>{alerts.length}</dd>
            </div>
          </dl>
        )}
      </section>

      {activeReiPlots.length > 0 && (
        <div className="ledger-strip strip-rei" role="status">
          <span className="strip-tag">REI KEEP-OUT</span>
          <span>
            Active worker re-entry restriction:{' '}
            {activeReiPlots
              .map(
                (p) =>
                  `${p.plot} (${p.crop} · ${formatReiCountdown(p.reiMinutesRemaining)})`
              )
              .join('  /  ')}
          </span>
        </div>
      )}

      {reviewCount > 0 && (
        <button type="button" className="ledger-strip strip-review" onClick={onReview}>
          <span className="strip-tag">REVIEW QUEUE</span>
          <span>
            {reviewCount} cloud-split offline {reviewCount === 1 ? 'entry' : 'entries'} awaiting
            grower confirmation
          </span>
          <ChevronRight size={16} />
        </button>
      )}

      {plots.length > 0 && (
        <>
          <div className="section-bar">
            <span className="eyebrow">ACTIVE BLOCKS ({plots.length})</span>
            <div className="segmented" role="tablist" aria-label="Plot view mode">
              <button
                type="button"
                role="tab"
                aria-selected={viewMode === 'cards'}
                className={viewMode === 'cards' ? 'active' : ''}
                onClick={() => setViewMode('cards')}
              >
                Index cards
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={viewMode === 'yard'}
                className={viewMode === 'yard' ? 'active' : ''}
                onClick={() => setViewMode('yard')}
              >
                Field grid
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={viewMode === 'calendar'}
                className={viewMode === 'calendar' ? 'active' : ''}
                onClick={() => setViewMode('calendar')}
              >
                21d schedule
              </button>
            </div>
          </div>

          {viewMode === 'cards' && (
            <div className="spec-grid">
              {plots.map((p) => (
                <PlotSpecCard key={`${p.plot}-${p.crop}`} plot={p} />
              ))}
            </div>
          )}

          {viewMode === 'yard' && <FarmYardGrid plots={plots} />}

          {viewMode === 'calendar' && <HarvestCalendarView plots={plots} />}

          <DiaryQueryBar records={records} plots={plots} />
        </>
      )}

      {records.length > 0 && (
        <section className="card ledger-table-card">
          <div className="card-head">
            <div>
              <h2 className="card-title">Signed application log</h2>
              <p className="card-sub">
                Chronological ledger sealed with SHA-256 record digests at confirmation time.
              </p>
            </div>
            <span className="mono small muted">{records.length} RECORDS</span>
          </div>

          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Applied</th>
                  <th>Block &amp; crop</th>
                  <th>Product / active ingredient</th>
                  <th>PHI / REI</th>
                  <th>Safe harvest</th>
                  <th>Digest &amp; sync</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {visibleRecords.map((r) => (
                  <tr key={r.id}>
                    <td className="mono">{formatDisplayDate(r.sprayDate)}</td>
                    <td>
                      <strong>{r.plot}</strong>
                      <span className="sub">
                        {r.crop}
                        {r.plotAreaHa ? ` · ${r.plotAreaHa} ha` : ''}
                      </span>
                    </td>
                    <td>
                      <strong>{r.productName.split(' (')[0]}</strong>
                      <span className="sub">
                        {r.activeIngredient}
                        {r.sourceType === 'grower_bottle_label' ? ' · Grower bottle' : ''}
                        {typeof r.rainMm3h === 'number' && r.rainMm3h >= 1
                          ? ` · ${r.rainMm3h}mm rain (08–11h)`
                          : ''}
                      </span>
                    </td>
                    <td className="mono">
                      {r.phiDays}d / {r.reiHours}h
                    </td>
                    <td className="mono">
                      <strong>{formatDisplayDate(r.safeHarvestDate)}</strong>
                    </td>
                    <td>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                        <code className="ledger-hash" title={r.integrityHash}>
                          {r.integrityHash.slice(0, 13)}
                        </code>
                        <span className="small muted">
                          {r.syncStatus === 'synced'
                            ? 'Synced'
                            : r.syncStatus === 'pending_sync'
                              ? 'Queued offline'
                              : 'Local device'}
                        </span>
                      </div>
                    </td>
                    <td>
                      <button
                        type="button"
                        className="btn btn-danger-ghost btn-sm btn-icon"
                        title="Delete entry"
                        aria-label={`Delete ${r.productName} entry`}
                        onClick={() => {
                          if (window.confirm('Delete this spray entry? This cannot be undone.')) {
                            void onDeleteRecord(r.id);
                          }
                        }}
                      >
                        <Trash2 size={15} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {records.length > 6 && (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              style={{ marginTop: 10 }}
              onClick={() => setShowAll((v) => !v)}
            >
              {showAll ? 'Show fewer rows' : `Show all ${records.length} rows`}
            </button>
          )}
        </section>
      )}
    </>
  );
}

/**
 * Disciplined Field Index Spec Card:
 * Authoritative tabular numeral, crisp 3px linear day bar, hairline key-value table,
 * and unclipped compliance footnotes — zero circular gauges, nested tinted banners, or emojis.
 */
function PlotSpecCard({ plot }: { plot: PlotSafetySummary }) {
  const status = plot.status.toLowerCase() as 'safe' | 'wait' | 'restricted';
  const totalDays = Math.max(plot.latestRecord.phiDays, plot.daysRemaining, 1);
  const pct =
    plot.status === 'SAFE'
      ? 100
      : Math.max(6, Math.round(((totalDays - plot.daysRemaining) / totalDays) * 100));

  return (
    <article className={`spec-card is-${status}`}>
      <header className="spec-head">
        <div className="spec-id">
          <div className="spec-code-row">
            <span className="spec-crop-code">{cropCode(plot.crop)}</span>
            <span className="spec-meta-inline">
              {plot.crop} · {plot.plotAreaHa.toFixed(1)} ha
            </span>
          </div>
          <h3 className="spec-plot-name">{plot.plot}</h3>
        </div>

        <div className="spec-readout">
          {plot.status === 'SAFE' ? (
            <>
              <strong className="spec-num is-safe">CLEAR</strong>
              <span className="spec-unit">HARVEST OK</span>
            </>
          ) : (
            <>
              <strong className={`spec-num is-${status}`}>{plot.daysRemaining}d</strong>
              <span className="spec-unit">
                {plot.status === 'RESTRICTED' ? 'MRL HOLD' : 'WAIT LEFT'}
              </span>
            </>
          )}
        </div>
      </header>

      <div className="spec-bar" aria-hidden="true">
        <div className="spec-bar-fill" style={{ width: `${pct}%` }} />
      </div>

      <dl className="spec-dl">
        <div>
          <dt>Safe date</dt>
          <dd className="mono">{formatDisplayDate(plot.safeHarvestDate)}</dd>
        </div>
        <div>
          <dt>Last input</dt>
          <dd>{plot.latestRecord.productName.split(' (')[0]}</dd>
        </div>
        <div>
          <dt>Applied / PHI</dt>
          <dd className="mono">
            {formatDisplayDate(plot.latestRecord.sprayDate)} ({plot.latestRecord.phiDays}d)
          </dd>
        </div>
        <div>
          <dt>Re-entry (REI)</dt>
          <dd className="mono">
            {plot.reentrySafe ? (
              `${plot.latestRecord.reiHours}h · clear`
            ) : (
              <span className="text-cloud">
                Keep out {formatReiCountdown(plot.reiMinutesRemaining)}
              </span>
            )}
          </dd>
        </div>
        <div className="spec-dl-wide">
          <dt>Market clearance</dt>
          <dd className="spec-markets mono">
            <span className={plot.euExportEligible ? 'mk-ok' : 'mk-hold'}>
              EU {plot.euExportEligible ? 'OK' : 'HOLD'}
            </span>
            <span className="mk-sep">/</span>
            <span className={plot.usEpaEligible ? 'mk-ok' : 'mk-hold'}>
              US {plot.usEpaEligible ? 'OK' : 'HOLD'}
            </span>
            {plot.omriOrganicEligible && (
              <>
                <span className="mk-sep">/</span>
                <span className="mk-ok">OMRI</span>
              </>
            )}
            {plot.repeatWarning && (
              <>
                <span className="mk-sep">/</span>
                <span className="mk-warn">{plot.repeatWarning.label.toUpperCase()}</span>
              </>
            )}
          </dd>
        </div>
      </dl>

      {(plot.restrictedWarning || plot.repeatWarning) && (
        <footer className="spec-notes">
          {plot.restrictedWarning && (
            <p className="spec-note is-alert">{plot.restrictedWarning}</p>
          )}
          {plot.repeatWarning && (
            <p className="spec-note is-warn">{plot.repeatWarning.detail}</p>
          )}
        </footer>
      )}
    </article>
  );
}

function DiaryQueryBar({
  records,
  plots,
}: {
  records: SprayRecord[];
  plots: PlotSafetySummary[];
}) {
  const [question, setQuestion] = useState('');
  const [asking, setAsking] = useState(false);
  const [result, setResult] = useState<{
    question: string;
    answer: string;
    route: InferenceRoute;
    latencyMs: number;
  } | null>(null);

  const examples = [
    ...plots.slice(0, 2).map((p) => `Can I harvest ${p.plot} ${p.crop} today?`),
    'Which plots are ready for market?',
  ];

  async function ask(q: string) {
    if (!q.trim()) return;
    setAsking(true);
    try {
      const res = await answerHarvestQuestionHybrid(q.trim(), records);
      setResult({ question: q.trim(), ...res });
      setQuestion('');
    } finally {
      setAsking(false);
    }
  }

  return (
    <section className="card query-card">
      <div className="query-head">
        <span className="eyebrow">DIARY LOOKUP (OFFLINE-READY)</span>
        <span className="small muted">Answers strictly from confirmed dates above</span>
      </div>

      <form
        className="query-form"
        onSubmit={(e) => {
          e.preventDefault();
          void ask(question);
        }}
      >
        <input
          className="input"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="Query a block or harvest date, e.g. Can I pick North Block today?"
          aria-label="Query diary harvest readiness"
        />
        <button type="submit" className="btn btn-secondary" disabled={asking || !question.trim()}>
          {asking ? 'Checking…' : 'Check ledger'}
        </button>
      </form>

      <div className="query-examples">
        <span className="small muted">Quick check:</span>
        {examples.map((q) => (
          <button key={q} type="button" className="text-link-btn" onClick={() => void ask(q)}>
            {q}
          </button>
        ))}
      </div>

      {result && (
        <div className="query-result">
          <div className="query-result-meta">
            <span className="mono small muted">Q: {result.question}</span>
            <RouteBadge route={result.route} latencyMs={result.latencyMs} compact />
          </div>
          <p className="query-result-body">{result.answer}</p>
        </div>
      )}
    </section>
  );
}
