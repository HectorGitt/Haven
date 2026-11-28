import { useState } from 'react';
import {
  CheckCircle2,
  Clock,
  ShieldAlert,
  MessageSquare,
  Trash2,
  Database,
  CloudOff,
  Cloud,
  Send,
  Lock,
} from 'lucide-react';
import type { InferenceRoute, SprayRecord } from '../types';
import { formatDisplayDate, summarizePlots } from '../engine/safetyMath';
import { answerHarvestQuestionHybrid } from '../services/hybridAi';
import { RouteBadge } from './RouteBadge';

interface Props {
  records: SprayRecord[];
  onDeleteRecord: (id: string) => Promise<void>;
  onLoadDemoData: () => void;
}

export function PlotDashboard({ records, onDeleteRecord, onLoadDemoData }: Props) {
  const summaries = summarizePlots(records);
  const [question, setQuestion] = useState('');
  const [asking, setAsking] = useState(false);
  const [qaResult, setQaResult] = useState<{
    answer: string;
    route: InferenceRoute;
    latencyMs: number;
  } | null>(null);

  async function handleAsk(qText: string) {
    if (!qText.trim()) return;
    setAsking(true);
    try {
      const res = await answerHarvestQuestionHybrid(qText.trim(), records);
      setQaResult(res);
    } finally {
      setAsking(false);
    }
  }

  return (
    <div className="dashboard-stack">
      <section className="card">
        <div className="card-header">
          <div>
            <h2>Block &amp; Plot Harvest Readiness</h2>
            <p className="muted">
              Computed deterministically from grower-confirmed spray logs, label Pre-Harvest Intervals, and destination MRL rules.
            </p>
          </div>
          {records.length === 0 && (
            <button type="button" className="btn btn-secondary" onClick={onLoadDemoData}>
              <Database size={15} />
              Load 3 Demo Plots
            </button>
          )}
        </div>

        {summaries.length === 0 ? (
          <div className="empty-state">
            <p>No spray entries logged yet. Log a spray above or load sample plots to see live harvest countdowns and MRL badges.</p>
          </div>
        ) : (
          <div className="plot-grid">
            {summaries.map((plot) => (
              <div
                key={`${plot.plot}-${plot.crop}`}
                className={`plot-card plot-${plot.status.toLowerCase()}`}
              >
                <div className="plot-card-top">
                  <div>
                    <h3 className="plot-name">{plot.plot}</h3>
                    <span className="crop-tag">{plot.crop}</span>
                  </div>
                  <span className={`status-pill status-${plot.status.toLowerCase()}`}>
                    {plot.status === 'SAFE' && <CheckCircle2 size={14} />}
                    {plot.status === 'WAIT' && <Clock size={14} />}
                    {plot.status === 'RESTRICTED' && <ShieldAlert size={14} />}
                    {plot.status === 'SAFE'
                      ? 'SAFE TO HARVEST'
                      : plot.status === 'RESTRICTED'
                        ? `MRL ALERT • WAIT ${plot.daysRemaining}d`
                        : `WAIT ${plot.daysRemaining} DAY${plot.daysRemaining === 1 ? '' : 'S'}`}
                  </span>
                </div>

                <div className="plot-date-line">
                  {plot.status === 'SAFE' ? (
                    <span>
                      Cleared on <strong>{formatDisplayDate(plot.safeHarvestDate)}</strong>
                    </span>
                  ) : (
                    <span>
                      Safe to harvest from <strong>{formatDisplayDate(plot.safeHarvestDate)}</strong>
                    </span>
                  )}
                </div>

                <div className="market-badges">
                  <span className={`mrl-chip ${plot.euExportEligible ? 'mrl-ok' : 'mrl-hold'}`}>
                    {plot.euExportEligible ? 'EU Export MRL OK' : 'EU Export Hold'}
                  </span>
                  <span className={`mrl-chip ${plot.usEpaEligible ? 'mrl-ok' : 'mrl-hold'}`}>
                    {plot.usEpaEligible ? 'US EPA OK' : 'US EPA Hold'}
                  </span>
                  {plot.omriOrganicEligible && (
                    <span className="mrl-chip mrl-organic">OMRI Organic</span>
                  )}
                </div>

                <div className="plot-meta">
                  <span>Last spray: {plot.latestRecord.productName}</span>
                  <span>
                    Sprayed {formatDisplayDate(plot.latestRecord.sprayDate)} • PHI {plot.latestRecord.phiDays}d • REI {plot.latestRecord.reiHours}h
                  </span>
                </div>

                {plot.restrictedWarning && (
                  <p className="plot-warning">{plot.restrictedWarning}</p>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="card">
        <div className="card-header">
          <div>
            <h2>
              <MessageSquare size={18} className="inline-icon" /> Ask My Diary (Offline Q&amp;A)
            </h2>
            <p className="muted">
              Ask in plain language—answers are strictly grounded in deterministic PHI &amp; MRL plot facts.
            </p>
          </div>
        </div>

        <div className="qa-row">
          <input
            type="text"
            className="qa-input"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder='e.g. "Can I harvest North Block tomatoes today?"'
            onKeyDown={(e) => {
              if (e.key === 'Enter') void handleAsk(question);
            }}
          />
          <button
            type="button"
            className="btn btn-primary"
            disabled={asking || !question.trim()}
            onClick={() => void handleAsk(question)}
          >
            <Send size={15} />
            {asking ? 'Checking...' : 'Ask'}
          </button>
        </div>

        <div className="example-chips">
          {[
            'Can I harvest North Block tomatoes today?',
            'Are Vineyard B grapes safe to pick for EU export?',
            'Which plots are ready for market today?',
          ].map((q) => (
            <button
              key={q}
              type="button"
              className="chip"
              onClick={() => {
                setQuestion(q);
                void handleAsk(q);
              }}
            >
              {q}
            </button>
          ))}
        </div>

        {qaResult && (
          <div className="qa-answer">
            <div className="qa-answer-header">
              <strong>Diary Answer</strong>
              <RouteBadge route={qaResult.route} latencyMs={qaResult.latencyMs} compact />
            </div>
            <p className="qa-answer-text">{qaResult.answer}</p>
          </div>
        )}
      </section>

      {records.length > 0 && (
        <section className="card">
          <div className="card-header">
            <div>
              <h2>Confirmed &amp; Signed Spray Log ({records.length})</h2>
              <p className="muted">
                Every entry carries a tamper-evident SHA-256 timestamp fingerprint and syncs to isolated Firestore storage when online.
              </p>
            </div>
          </div>

          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Block &amp; Crop</th>
                  <th>Product</th>
                  <th>PHI</th>
                  <th>Safe Harvest</th>
                  <th>Integrity Hash</th>
                  <th>Sync</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {records.map((r) => (
                  <tr key={r.id}>
                    <td>{formatDisplayDate(r.sprayDate)}</td>
                    <td>
                      <strong>{r.plot}</strong>
                      <div className="muted-sm">{r.crop}</div>
                    </td>
                    <td>
                      {r.productName}
                      <div className="muted-sm">{r.activeIngredient}</div>
                    </td>
                    <td>{r.phiDays}d</td>
                    <td>
                      <strong>{formatDisplayDate(r.safeHarvestDate)}</strong>
                    </td>
                    <td>
                      <span className="hash-chip" title={r.integrityHash}>
                        <Lock size={11} />
                        {r.integrityHash.slice(0, 13)}
                      </span>
                    </td>
                    <td>
                      <span className={`sync-pill sync-${r.syncStatus}`}>
                        {r.syncStatus === 'synced' ? <Cloud size={12} /> : <CloudOff size={12} />}
                        {r.syncStatus === 'synced'
                          ? 'Synced'
                          : r.syncStatus === 'pending_sync'
                            ? 'Queued'
                            : 'Local'}
                      </span>
                    </td>
                    <td>
                      <button
                        type="button"
                        className="btn-icon-danger"
                        title="Delete record"
                        onClick={() => void onDeleteRecord(r.id)}
                      >
                        <Trash2 size={15} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
