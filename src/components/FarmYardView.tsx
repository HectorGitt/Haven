import { CheckCircle2, ShieldAlert, Repeat, Timer, CalendarDays } from 'lucide-react';
import type { PlotSafetySummary, SprayRecord } from '../types';
import { plotLocation, satelliteImageUrl } from '../services/place';
import { FieldPhoto } from './FieldPhoto';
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

export const plotKey = (p: PlotSafetySummary) => `${p.plot}__${p.crop}`;

interface FarmYardProps {
  plots: PlotSafetySummary[];
  records: SprayRecord[];
  selectedKey: string | null;
  onSelect: (key: string) => void;
}

/**
 * The farm drawn as fields on a patch of land: each plot sized by its area, striped with
 * crop rows, coloured by whether it can be harvested, with the days left in large type.
 * Works fully offline (no map tiles). Tapping a field selects it.
 */
export function FarmYard({ plots, records, selectedKey, onSelect }: FarmYardProps) {
  return (
    <div className="yard" role="list" aria-label="Your fields">
      {plots.map((p) => {
        const key = plotKey(p);
        const status = p.status.toLowerCase();
        const wide = p.plotAreaHa >= 2.5;
        const loc = plotLocation(p, records);
        const photo = loc ? satelliteImageUrl(loc, { width: wide ? 480 : 240, height: 180, zoom: 18 }) : null;
        const label =
          p.status === 'SAFE'
            ? `${p.plot}, ${p.crop}: safe to harvest`
            : `${p.plot}, ${p.crop}: ${p.daysRemaining} days until safe${
                p.status === 'RESTRICTED' ? ', export alert' : ''
              }`;
        return (
          <button
            key={key}
            type="button"
            role="listitem"
            aria-label={label}
            aria-pressed={selectedKey === key}
            className={`yard-field is-${status} ${wide ? 'is-wide' : ''} ${photo ? 'has-photo' : ''} ${
              selectedKey === key ? 'is-selected' : ''
            }`}
            onClick={() => onSelect(key)}
          >
            <span className="yard-field-rows" aria-hidden="true" />
            <FieldPhoto className="yard-field-photo" src={photo} alt="" />
            <span className="yard-field-top">
              <span className="yard-field-crop" aria-hidden="true">
                <CropIcon crop={p.crop} size={20} />
              </span>
              <span className="yard-field-flags" aria-hidden="true">
                {p.status === 'RESTRICTED' && <ShieldAlert size={16} />}
                {!p.reentrySafe && <Timer size={16} />}
                {p.repeatWarning && <Repeat size={15} />}
              </span>
            </span>
            <span className="yard-field-count" aria-hidden="true">
              {p.status === 'SAFE' ? (
                <>
                  <CheckCircle2 size={30} strokeWidth={2.4} />
                  <small>Ready</small>
                </>
              ) : (
                <>
                  <strong>{p.daysRemaining}</strong>
                  <small>{p.daysRemaining === 1 ? 'day' : 'days'}</small>
                </>
              )}
            </span>
            <span className="yard-field-name" aria-hidden="true">
              {p.plot}
              <small>
                {p.crop} · {p.plotAreaHa.toFixed(1)} ha
              </small>
            </span>
          </button>
        );
      })}
    </div>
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
