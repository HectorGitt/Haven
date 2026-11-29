import { useState } from 'react';
import type { PlotSafetySummary } from '../types';
import { addDaysIso, formatDisplayDate, formatIsoDate } from '../engine/safetyMath';
import { cropCode } from '../data/crops';

interface YardProps {
  plots: PlotSafetySummary[];
}

export function formatReiCountdown(minutes: number): string {
  if (minutes <= 0) return 'Clear';
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m}m left`;
  return m > 0 ? `${h}h ${m}m left` : `${h}h left`;
}

export function FarmYardGrid({ plots }: YardProps) {
  const [selectedKey, setSelectedKey] = useState<string | null>(
    plots[0] ? `${plots[0].plot}__${plots[0].crop}` : null
  );

  const selected =
    plots.find((p) => `${p.plot}__${p.crop}` === selectedKey) ?? plots[0] ?? null;

  return (
    <section className="card">
      <div className="card-head">
        <div>
          <h2 className="card-title">Field block diagram</h2>
          <p className="card-sub">
            Proportional hectare blocks rendered offline with zero external map tiles. Select a
            parcel to inspect active intervals.
          </p>
        </div>
        <div className="yard-legend">
          <span className="legend-dot is-safe">Cleared</span>
          <span className="legend-dot is-wait">PHI wait</span>
          <span className="legend-dot is-restricted">MRL hold</span>
          <span className="legend-dot is-rei">REI keep-out</span>
        </div>
      </div>

      <div className="yard-grid" role="list" aria-label="Farm field blocks">
        {plots.map((p) => {
          const key = `${p.plot}__${p.crop}`;
          const active = selected && `${selected.plot}__${selected.crop}` === key;
          const spanCols = p.plotAreaHa >= 2.5 ? 2 : 1;
          const status = p.status.toLowerCase();
          return (
            <button
              key={key}
              type="button"
              role="listitem"
              style={{ gridColumn: `span ${spanCols}` }}
              className={`yard-tile is-${status} ${!p.reentrySafe ? 'has-rei' : ''} ${
                active ? 'is-selected' : ''
              }`}
              onClick={() => setSelectedKey(key)}
            >
              <div className="yard-furrows" aria-hidden="true" />
              <div className="yard-tile-top">
                <span className="spec-crop-code">{cropCode(p.crop)}</span>
                <span className="yard-area">{p.plotAreaHa.toFixed(1)} ha</span>
              </div>
              <div className="yard-tile-mid">
                <strong>{p.plot}</strong>
                <span>{p.crop}</span>
              </div>
              <div className="yard-tile-foot mono">
                {p.status === 'SAFE' ? (
                  <span className="yard-pill safe">CLEAR</span>
                ) : p.status === 'RESTRICTED' ? (
                  <span className="yard-pill restricted">{p.daysRemaining}d · HOLD</span>
                ) : (
                  <span className="yard-pill wait">{p.daysRemaining}d WAIT</span>
                )}
                {!p.reentrySafe && (
                  <span className="yard-pill rei">
                    REI {formatReiCountdown(p.reiMinutesRemaining)}
                  </span>
                )}
                {p.repeatWarning && (
                  <span className="yard-pill stack">{p.repeatWarning.count14d}× STACK</span>
                )}
              </div>
            </button>
          );
        })}
      </div>

      {selected && (
        <div className="yard-inspector">
          <div className="yard-inspector-head">
            <div>
              <strong>
                {selected.plot} · {selected.crop} ({selected.plotAreaHa.toFixed(1)} ha)
              </strong>
              <span className="small muted" style={{ display: 'block', marginTop: 2 }}>
                Last input: {selected.latestRecord.productName.split(' (')[0]} on{' '}
                {formatDisplayDate(selected.latestRecord.sprayDate)} · Safe harvest:{' '}
                <b className="mono">{formatDisplayDate(selected.safeHarvestDate)}</b>
              </span>
            </div>
            <div className="spec-markets mono">
              <span className={selected.euExportEligible ? 'mk-ok' : 'mk-hold'}>
                EU {selected.euExportEligible ? 'OK' : 'HOLD'}
              </span>
              <span className="mk-sep">/</span>
              <span className={selected.usEpaEligible ? 'mk-ok' : 'mk-hold'}>
                US {selected.usEpaEligible ? 'OK' : 'HOLD'}
              </span>
            </div>
          </div>
          {!selected.reentrySafe && (
            <p className="small text-cloud" style={{ marginTop: 8 }}>
              <strong>Worker Keep-Out active:</strong> {selected.latestRecord.reiHours}h label
              re-entry window ({formatReiCountdown(selected.reiMinutesRemaining)}).
            </p>
          )}
          {selected.repeatWarning && (
            <p className="small text-wait" style={{ marginTop: 8 }}>
              <strong>{selected.repeatWarning.label}:</strong> {selected.repeatWarning.detail}
            </p>
          )}
        </div>
      )}
    </section>
  );
}

export function HarvestCalendarView({ plots }: YardProps) {
  const todayIso = formatIsoDate(new Date());
  const readyNow = plots.filter((p) => p.daysRemaining === 0);

  const days = Array.from({ length: 21 }, (_, idx) => {
    const iso = addDaysIso(todayIso, idx);
    const d = new Date(`${iso}T00:00:00`);
    const unlocking = plots.filter(
      (p) => p.daysRemaining > 0 && p.safeHarvestDate === iso
    );
    return {
      iso,
      isToday: idx === 0,
      dayNum: d.getDate(),
      weekday: d.toLocaleDateString('en-GB', { weekday: 'short' }),
      month: d.toLocaleDateString('en-GB', { month: 'short' }),
      unlocking,
    };
  });

  const beyond21 = plots.filter((p) => p.daysRemaining > 20);

  return (
    <section className="card">
      <div className="card-head">
        <div>
          <h2 className="card-title">21-day clearance schedule</h2>
          <p className="card-sub">
            Calendar view of upcoming Pre-Harvest Interval (PHI) release dates across active blocks.
          </p>
        </div>
      </div>

      {readyNow.length > 0 && (
        <div className="cal-ready-strip">
          <span className="eyebrow" style={{ color: 'var(--safe)' }}>
            CLEARED TODAY:
          </span>
          {readyNow.map((p) => (
            <span key={`${p.plot}-${p.crop}`} className="mono small">
              <strong>{p.plot}</strong> ({p.crop})
            </span>
          ))}
        </div>
      )}

      <div className="cal-grid">
        {days.map((day) => (
          <div
            key={day.iso}
            className={`cal-cell ${day.isToday ? 'is-today' : ''} ${
              day.unlocking.length > 0 ? 'has-unlock' : ''
            }`}
          >
            <div className="cal-cell-head">
              <span className="cal-weekday">{day.isToday ? 'Today' : day.weekday}</span>
              <strong className="cal-day mono">
                {day.dayNum} <small>{day.month}</small>
              </strong>
            </div>
            {day.unlocking.length > 0 ? (
              <div className="cal-events">
                {day.unlocking.map((u) => (
                  <span
                    key={`${u.plot}-${u.crop}`}
                    className={`cal-event ${u.restrictedWarning ? 'is-alert' : 'is-safe'}`}
                    title={`${u.plot} (${u.crop}) clears PHI on ${formatDisplayDate(day.iso)}`}
                  >
                    {u.plot} · {cropCode(u.crop)}
                  </span>
                ))}
              </div>
            ) : (
              <span className="cal-empty">—</span>
            )}
          </div>
        ))}
      </div>

      {beyond21.length > 0 && (
        <p className="small muted mono" style={{ marginTop: 12 }}>
          Beyond 21d:{' '}
          {beyond21
            .map(
              (p) => `${p.plot} (${p.crop} · ${formatDisplayDate(p.safeHarvestDate)})`
            )
            .join('  /  ')}
        </p>
      )}
    </section>
  );
}
