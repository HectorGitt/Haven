import { useState } from 'react';
import {
  CheckCircle2,
  Clock,
  ShieldAlert,
  Repeat,
  Timer,
  CalendarDays,
} from 'lucide-react';
import type { PlotSafetySummary } from '../types';
import { addDaysIso, formatDisplayDate, formatIsoDate } from '../engine/safetyMath';
import { CropIcon } from './CropIcon';

interface YardProps {
  plots: PlotSafetySummary[];
}

export function formatReiCountdown(minutes: number): string {
  if (minutes <= 0) return 'Safe to enter';
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m}m left`;
  return m > 0 ? `${h}h ${m}m left` : `${h}h left`;
}

/**
 * Zero-tile, 100% offline visual Farm Yard layout.
 * Renders proportional field blocks sized by hectare area, color-coded by
 * harvest safety, with active Worker Keep-Out (REI) badges and click-to-inspect details.
 */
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
          <h2 className="card-title">Farm yard layout</h2>
          <p className="card-sub">
            Field blocks scaled by area. Works offline with zero map tiles—tap any block to inspect
            its waiting period, worker re-entry clock, and market status.
          </p>
        </div>
        <div className="yard-legend">
          <span className="legend-dot is-safe">Ready</span>
          <span className="legend-dot is-wait">Waiting</span>
          <span className="legend-dot is-restricted">Export alert</span>
          <span className="legend-dot is-rei">Keep out (REI)</span>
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
                <span className="yard-crop-icon" aria-hidden="true">
                  <CropIcon crop={p.crop} size={22} />
                </span>
                <span className="yard-area">{p.plotAreaHa.toFixed(1)} ha</span>
              </div>
              <div className="yard-tile-mid">
                <strong>{p.plot}</strong>
                <span>{p.crop}</span>
              </div>
              <div className="yard-tile-foot">
                {p.status === 'SAFE' ? (
                  <span className="yard-pill safe">
                    <CheckCircle2 size={12} /> Ready
                  </span>
                ) : p.status === 'RESTRICTED' ? (
                  <span className="yard-pill restricted">
                    <ShieldAlert size={12} /> {p.daysRemaining}d · Alert
                  </span>
                ) : (
                  <span className="yard-pill wait">
                    <Clock size={12} /> {p.daysRemaining}d left
                  </span>
                )}
                {!p.reentrySafe && (
                  <span className="yard-pill rei" title="Worker Restricted-Entry Interval active">
                    <Timer size={12} /> Keep out {formatReiCountdown(p.reiMinutesRemaining)}
                  </span>
                )}
                {p.repeatWarning && (
                  <span className="yard-pill stack" title={p.repeatWarning.detail}>
                    <Repeat size={11} /> {p.repeatWarning.count14d}×
                  </span>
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
                <CropIcon crop={selected.crop} /> {selected.plot} · {selected.crop} (
                {selected.plotAreaHa.toFixed(1)} ha)
              </strong>
              <span className="small muted" style={{ display: 'block', marginTop: 2 }}>
                Last spray: {selected.latestRecord.productName.split(' (')[0]} on{' '}
                {formatDisplayDate(selected.latestRecord.sprayDate)} · Safe from{' '}
                <b>{formatDisplayDate(selected.safeHarvestDate)}</b>
              </span>
            </div>
            <div className="plot-markets">
              <span
                className={`badge ${
                  selected.euExportEligible ? 'badge-safe' : 'badge-restricted'
                }`}
              >
                {selected.euExportEligible ? 'EU export OK' : 'EU export hold'}
              </span>
              <span
                className={`badge ${
                  selected.usEpaEligible ? 'badge-safe' : 'badge-restricted'
                }`}
              >
                {selected.usEpaEligible ? 'US OK' : 'US hold'}
              </span>
            </div>
          </div>
          {!selected.reentrySafe && (
            <p className="small text-cloud" style={{ marginTop: 8 }}>
              <Timer size={13} style={{ verticalAlign: '-2px' }} />{' '}
              <strong>Worker Keep-Out active:</strong> {selected.latestRecord.reiHours}h label
              re-entry window ({formatReiCountdown(selected.reiMinutesRemaining)}). Do not send
              unprotected workers into this block yet.
            </p>
          )}
          {selected.repeatWarning && (
            <p className="small text-wait" style={{ marginTop: 8 }}>
              <Repeat size={13} style={{ verticalAlign: '-2px' }} />{' '}
              <strong>{selected.repeatWarning.label}:</strong> {selected.repeatWarning.detail}
            </p>
          )}
        </div>
      )}
    </section>
  );
}

/**
 * 21-day offline Harvest Unlock Calendar showing which day each waiting plot becomes safe.
 */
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
          <h2 className="card-title">
            <CalendarDays size={18} /> 21-day harvest calendar
          </h2>
          <p className="card-sub">
            Plan picking crews and truck bookings around the exact day each block clears its label
            waiting period.
          </p>
        </div>
      </div>

      {readyNow.length > 0 && (
        <div className="cal-ready-strip">
          <strong>Ready to pick today:</strong>
          {readyNow.map((p) => (
            <span key={`${p.plot}-${p.crop}`} className="badge badge-safe">
              <CropIcon crop={p.crop} /> {p.plot} ({p.crop})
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
              <strong className="cal-day">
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
                    <CropIcon crop={u.crop} /> {u.plot}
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
        <p className="small muted" style={{ marginTop: 12 }}>
          Clears after 21 days:{' '}
          {beyond21
            .map(
              (p) => `${p.plot} (${p.crop} · safe ${formatDisplayDate(p.safeHarvestDate)})`
            )
            .join(' · ')}
        </p>
      )}
    </section>
  );
}
