import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  ShieldAlert,
  PenLine,
  Sprout,
  Send,
  MessageCircle,
  Trash2,
  Cloud,
  CloudOff,
  Lock,
  CloudUpload,
  ChevronRight,
  Check,
  Repeat,
  Timer,
  CloudRain,
  LayoutGrid,
  Map as MapIcon,
  CalendarDays,
} from 'lucide-react';
import type {
  InferenceRoute,
  PlotSafetySummary,
  ProductEntry,
  SprayRecord,
} from '../types';
import { formatDisplayDate, formatIsoDate, summarizePlots } from '../engine/safetyMath';
import { answerHarvestQuestionHybrid } from '../services/hybridAi';
import { CropIcon } from './CropIcon';
import { RouteBadge } from './RouteBadge';
import { FarmYard, HarvestCalendarView, formatReiCountdown, plotKey } from './FarmYardView';
import { MarketMark } from './MarketMark';
import { FieldPhoto } from './FieldPhoto';
import { WeatherCard } from './WeatherCard';
import { SpeakButton } from './SpeakButton';
import { ReminderToggle } from './ReminderToggle';
import { plotLocation, satelliteImageUrl } from '../services/place';

interface Props {
  records: SprayRecord[];
  products: ProductEntry[];
  reviewCount: number;
  onLog: () => void;
  onReview: () => void;
  onLoadDemoData: () => void;
  onDeleteRecord: (id: string) => Promise<void>;
  isOnline: boolean;
}

type PlotViewMode = 'yard' | 'list' | 'calendar';

function greeting(): string {
  const h = new Date().getHours();
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
}

function shortDate(iso: string): { day: string; month: string } {
  const d = new Date(`${iso}T00:00:00`);
  return {
    day: String(d.getDate()),
    month: d.toLocaleDateString('en-GB', { month: 'short' }),
  };
}

export function FarmHome({
  records,
  products,
  reviewCount,
  onLog,
  onReview,
  onLoadDemoData,
  onDeleteRecord,
  isOnline,
}: Props) {
  // Tick once every 30s so active Worker Keep-Out (REI) minute countdowns stay fresh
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

  const [viewMode, setViewMode] = useState<PlotViewMode>('yard');
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const selectedPlot = plots.find((p) => plotKey(p) === selectedKey) ?? plots[0] ?? null;
  const [showAll, setShowAll] = useState(false);
  const visibleRecords = showAll ? records : records.slice(0, 5);

  return (
    <>
      {plots.length === 0 ? (
        <section className="hero">
          <p className="hero-greeting">{greeting()}</p>
          <h1 className="hero-headline">
            Know the exact day each plot is <em>safe to harvest</em>.
          </h1>
          <p className="hero-sub">
            Log each spray in your own words, even with no signal. Haven reads the label waiting
            period and counts the days down for you.
          </p>
          <div className="hero-actions">
            <button type="button" className="btn btn-primary btn-lg" onClick={onLog}>
              <PenLine size={18} />
              Log a spray
            </button>
            {records.length === 0 && (
              <button type="button" className="btn btn-secondary btn-lg" onClick={onLoadDemoData}>
                <Sprout size={18} />
                Try with sample plots
              </button>
            )}
          </div>
        </section>
      ) : (
        <header className="home-head">
          <div>
            <p className="home-greeting">{greeting()}</p>
            <h1 className="home-headline">
              {ready.length === plots.length ? (
                <>
                  All {plots.length} plot{plots.length === 1 ? ' is' : 's are'} safe to harvest.
                </>
              ) : ready.length > 0 ? (
                <>
                  {ready.length} of {plots.length} plots {ready.length === 1 ? 'is' : 'are'} safe
                  to harvest today.
                </>
              ) : (
                <>Nothing to pick yet. Next plot clears {formatDisplayDate(next!.safeHarvestDate)}.</>
              )}
            </h1>
            <p className="home-tally">
              <span className="tally is-safe">{ready.length} ready</span>
              <span className="tally is-wait">
                {plots.filter((p) => p.status === 'WAIT').length} waiting
              </span>
              {alerts.length > 0 && <span className="tally is-alert">{alerts.length} alert</span>}
            </p>
          </div>
          <div className="home-actions">
            <button type="button" className="btn btn-primary btn-lg" onClick={onLog}>
              <PenLine size={18} />
              Log a spray
            </button>
            <ReminderToggle />
          </div>
        </header>
      )}

      <WeatherCard records={records} isOnline={isOnline} />

      {activeReiPlots.length > 0 && (
        <div className="alert alert-info" role="status">
          <Timer size={18} />
          <div className="alert-body">
            <span>
              <strong>Worker Keep-Out (REI) active right now:</strong>{' '}
              {activeReiPlots
                .map(
                  (p) =>
                    `${p.plot} (${p.crop}: ${formatReiCountdown(p.reiMinutesRemaining)} after ${
                      p.latestRecord.productName.split(' (')[0]
                    })`
                )
                .join(' · ')}
              . Keep unprotected workers out until the label re-entry time ends.
            </span>
          </div>
        </div>
      )}

      {reviewCount > 0 && (
        <button
          type="button"
          className="banner"
          onClick={onReview}
          style={{ border: 0, textAlign: 'left' }}
        >
          <CloudUpload size={18} />
          <span>
            <strong>
              {reviewCount} entr{reviewCount === 1 ? 'y' : 'ies'} from your offline notes
            </strong>{' '}
            {reviewCount === 1 ? 'is' : 'are'} ready to check and confirm.
          </span>
          <ChevronRight size={18} />
        </button>
      )}

      {plots.length > 0 && (
        <>
          <div className="section-title plot-toolbar">
            <h2>Your plots</h2>
            <div className="segmented" role="tablist" aria-label="Plot view mode">
              <button
                type="button"
                role="tab"
                aria-selected={viewMode === 'yard'}
                className={viewMode === 'yard' ? 'active' : ''}
                onClick={() => setViewMode('yard')}
              >
                <MapIcon size={14} style={{ verticalAlign: '-2px', marginRight: 5 }} />
                Fields
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={viewMode === 'list'}
                className={viewMode === 'list' ? 'active' : ''}
                onClick={() => setViewMode('list')}
              >
                <LayoutGrid size={14} style={{ verticalAlign: '-2px', marginRight: 5 }} />
                List
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={viewMode === 'calendar'}
                className={viewMode === 'calendar' ? 'active' : ''}
                onClick={() => setViewMode('calendar')}
              >
                <CalendarDays size={14} style={{ verticalAlign: '-2px', marginRight: 5 }} />
                Calendar
              </button>
            </div>
          </div>

          {viewMode === 'list' && (
            <div className="plot-grid">
              {plots.map((p) => (
                <PlotCard key={`${p.plot}-${p.crop}`} plot={p} records={records} />
              ))}
            </div>
          )}

          {viewMode === 'yard' && (
            <div className="yard-layout">
              <FarmYard
                plots={plots}
                records={records}
                selectedKey={selectedPlot ? plotKey(selectedPlot) : null}
                onSelect={(key) => {
                  setSelectedKey(key);
                  // On a phone the details sit below the yard: bring them into view.
                  if (window.matchMedia('(max-width: 899px)').matches) {
                    requestAnimationFrame(() =>
                      document
                        .querySelector('.yard-layout .plot-card')
                        ?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
                    );
                  }
                }}
              />
              {selectedPlot && <PlotCard plot={selectedPlot} records={records} />}
            </div>
          )}

          {viewMode === 'calendar' && <HarvestCalendarView plots={plots} />}

          <AskDiary records={records} plots={plots} />
        </>
      )}

      {records.length > 0 && (
        <section className="card">
          <div className="card-head">
            <div>
              <h2 className="card-title">Spray log</h2>
              <p className="card-sub">
                Every entry you confirm is sealed with a fingerprint, so a buyer can tell it was not
                changed later.
              </p>
            </div>
            <span className="badge badge-neutral">{records.length} entries</span>
          </div>
          <ul className="timeline">
            {visibleRecords.map((r) => {
              const d = shortDate(r.sprayDate);
              return (
                <li key={r.id} className="timeline-item">
                  <div className="timeline-date">
                    <strong>{d.day}</strong>
                    <span>{d.month}</span>
                  </div>
                  <div className="timeline-main">
                    <span className="timeline-title">
                      {r.productName.split(' (')[0]} on <CropIcon crop={r.crop} /> {r.crop}
                    </span>
                    <span className="timeline-sub">
                      {r.plot}
                      {r.plotAreaHa ? ` (${r.plotAreaHa} ha)` : ''} · {r.activeIngredient} · safe
                      from <strong>{formatDisplayDate(r.safeHarvestDate)}</strong>
                    </span>
                    <div className="timeline-tags">
                      <span className="hash" title={`Record fingerprint: ${r.integrityHash}`}>
                        <Lock size={11} />
                        {r.integrityHash.slice(0, 10)}
                      </span>
                      {r.sourceType === 'grower_bottle_label' && (
                        <span className="badge badge-wait" title="Waiting days confirmed by grower from physical bottle">
                          From your bottle label
                        </span>
                      )}
                      {typeof r.rainMm3h === 'number' && r.rainMm3h >= 1 && (
                        <span
                          className="badge badge-cloud"
                          title="Measured precipitation at field GPS pin on spray morning"
                        >
                          <CloudRain size={11} /> {r.rainMm3h} mm rain (08–11h)
                        </span>
                      )}
                      <span className="sync-note">
                        {r.syncStatus === 'synced' ? <Cloud size={12} /> : <CloudOff size={12} />}
                        {r.syncStatus === 'synced'
                          ? 'Backed up'
                          : r.syncStatus === 'pending_sync'
                            ? 'Waiting for signal'
                            : 'On this device'}
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn btn-danger-ghost btn-sm btn-icon"
                    title="Delete this entry"
                    aria-label={`Delete ${r.productName} entry`}
                    onClick={() => {
                      if (window.confirm('Delete this spray entry? This cannot be undone.')) {
                        void onDeleteRecord(r.id);
                      }
                    }}
                  >
                    <Trash2 size={16} />
                  </button>
                </li>
              );
            })}
          </ul>
          {records.length > 5 && (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              style={{ marginTop: 8 }}
              onClick={() => setShowAll((v) => !v)}
            >
              {showAll ? 'Show fewer' : `Show all ${records.length} entries`}
            </button>
          )}
        </section>
      )}
    </>
  );
}

/** Dates for the voice: "16 December", not "16 Dec 2026". */
function spokenDate(iso: string): string {
  return new Date(`${iso}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' });
}

function PlotCard({ plot, records }: { plot: PlotSafetySummary; records: SprayRecord[] }) {
  const loc = plotLocation(plot, records);
  const photo = loc ? satelliteImageUrl(loc, { width: 600, height: 220, zoom: 17 }) : null;
  const spoken = [
    `${plot.plot}, ${plot.crop}.`,
    plot.status === 'SAFE'
      ? `Safe to harvest. The waiting period ended on ${spokenDate(plot.safeHarvestDate)}.`
      : `Do not harvest yet. ${plot.daysRemaining} ${plot.daysRemaining === 1 ? 'day' : 'days'} left. Safe from ${spokenDate(plot.safeHarvestDate)}.`,
    plot.restrictedWarning ? 'This lot has an export restriction.' : '',
    !plot.reentrySafe ? 'Keep workers out of this field for now.' : '',
  ]
    .filter(Boolean)
    .join(' ');
  const status = plot.status.toLowerCase() as 'safe' | 'wait' | 'restricted';
  const total = Math.max(plot.latestRecord.phiDays, plot.daysRemaining, 1);
  const progress = plot.status === 'SAFE' ? 1 : (total - plot.daysRemaining) / total;
  const r = 30;
  const c = 2 * Math.PI * r;

  return (
    <article className={`plot-card is-${status}`}>
      <FieldPhoto
        className="plot-photo"
        src={photo}
        alt={`Satellite view of ${plot.plot}`}
      />
      <div className="plot-top">
        <div className="plot-ring" aria-hidden="true">
          <svg viewBox="0 0 72 72">
            <circle className="plot-ring-track" cx="36" cy="36" r={r} fill="none" strokeWidth="7" />
            <circle
              className="plot-ring-fill"
              cx="36"
              cy="36"
              r={r}
              fill="none"
              strokeWidth="7"
              strokeLinecap="round"
              strokeDasharray={c}
              strokeDashoffset={c * (1 - progress)}
            />
          </svg>
          <div className="plot-ring-label">
            {plot.status === 'SAFE' ? (
              <div>
                <Check size={30} strokeWidth={3} />
              </div>
            ) : (
              <div>
                <strong>{plot.daysRemaining}</strong>
                <span>{plot.daysRemaining === 1 ? 'day' : 'days'}</span>
              </div>
            )}
          </div>
        </div>
        <SpeakButton text={spoken} label={`Read ${plot.plot} aloud`} />
        <div className="plot-title">
          <h3 className="plot-name">{plot.plot}</h3>
          <span className="plot-crop">
            <span aria-hidden="true"><CropIcon crop={plot.crop} /></span>
            {plot.crop} · {plot.plotAreaHa.toFixed(1)} ha
          </span>
        </div>
      </div>

      <div className="plot-verdict">
        {plot.status === 'SAFE' ? (
          <CheckCircle2 size={20} />
        ) : plot.status === 'RESTRICTED' ? (
          <ShieldAlert size={20} />
        ) : (
          <Clock size={20} />
        )}
        <div>
          <strong>
            {plot.status === 'SAFE'
              ? 'Safe to harvest'
              : plot.status === 'RESTRICTED'
                ? 'Do not harvest · export alert'
                : 'Do not harvest yet'}
          </strong>
          <span>
            {plot.status === 'SAFE'
              ? `Waiting period ended ${formatDisplayDate(plot.safeHarvestDate)}`
              : `Safe from ${formatDisplayDate(plot.safeHarvestDate)}`}
          </span>
        </div>
      </div>

      <div className="plot-meta">
        <span>
          Last spray <strong>{plot.latestRecord.productName.split(' (')[0]}</strong> on{' '}
          {formatDisplayDate(plot.latestRecord.sprayDate)}
        </span>
        <span>
          Label wait {plot.latestRecord.phiDays} days · re-entry{' '}
          {plot.reentrySafe ? (
            `${plot.latestRecord.reiHours} h (clear)`
          ) : (
            <strong className="text-cloud">
              Keep out ({formatReiCountdown(plot.reiMinutesRemaining)})
            </strong>
          )}
          {plot.recordCount > 1 ? ` · ${plot.recordCount} sprays` : ''}
        </span>
      </div>

      <div className="plot-markets">
        <span className={`market ${plot.euExportEligible ? 'is-ok' : 'is-held'}`}>
          <MarketMark ok={plot.euExportEligible} /> EU export
        </span>
        <span className={`market ${plot.usEpaEligible ? 'is-ok' : 'is-held'}`}>
          <MarketMark ok={plot.usEpaEligible} /> US
        </span>
        {plot.omriOrganicEligible && (
          <span className="market is-ok">
            <MarketMark ok /> Organic
          </span>
        )}
        {plot.repeatWarning && (
          <span className="market is-warn" title={plot.repeatWarning.detail}>
            <Repeat size={12} /> {plot.repeatWarning.label}
          </span>
        )}
      </div>

      {plot.repeatWarning && (
        <p className="plot-stack-note">{plot.repeatWarning.detail}</p>
      )}

      {plot.restrictedWarning && (
        <div className="plot-warning" title={plot.restrictedWarning}>
          <p className="plot-warning-text">{plot.restrictedWarning}</p>
        </div>
      )}
    </article>
  );
}

function AskDiary({ records, plots }: { records: SprayRecord[]; plots: PlotSafetySummary[] }) {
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
    <section className="card">
      <div className="card-head">
        <div>
          <h2 className="card-title">
            <MessageCircle size={18} /> Ask your diary
          </h2>
          <p className="card-sub">
            Plain-language answers that only use the dates in your diary. Works offline.
          </p>
        </div>
      </div>
      <div className="ask">
        <form
          className="ask-row"
          onSubmit={(e) => {
            e.preventDefault();
            void ask(question);
          }}
        >
          <input
            className="input"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Can I harvest the back plot today?"
            aria-label="Ask a question about your plots"
          />
          <button type="submit" className="btn btn-primary" disabled={asking || !question.trim()}>
            <Send size={16} />
            <span className="chip-label-long">{asking ? 'Checking…' : 'Ask'}</span>
          </button>
        </form>
        <div className="chips">
          {examples.map((q) => (
            <button key={q} type="button" className="chip" onClick={() => void ask(q)}>
              {q}
            </button>
          ))}
        </div>
        {result && (
          <div className="answer">
            <span className="answer-avatar">
              <Sprout size={16} />
            </span>
            <div className="answer-body">
              <span className="small muted">“{result.question}”</span>
              <p className="answer-text">{result.answer}</p>
              <div>
                <RouteBadge route={result.route} latencyMs={result.latencyMs} compact />
              </div>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
