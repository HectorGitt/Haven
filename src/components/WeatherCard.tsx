import { useEffect, useState } from 'react';
import { CloudRain, CloudSun, Droplets, LocateFixed, MapPin, Wind } from 'lucide-react';
import type { SprayRecord } from '../types';
import { fetchFarmWeather, type FarmWeather } from '../services/cloud';
import { farmLocation, saveFarmLocation, type LatLon } from '../services/place';
import { getFirebaseRuntime } from '../services/firebase';

interface Props {
  records: SprayRecord[];
  isOnline: boolean;
}

function hourLabel(iso: string | null, timeZone: string | null): string {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleTimeString('en-GB', {
      hour: '2-digit',
      timeZone: timeZone ?? undefined,
    });
  } catch {
    return '';
  }
}

function WeatherIcon({ uri, size, alt }: { uri: string | null; size: number; alt: string }) {
  const [failed, setFailed] = useState(false);
  if (!uri || failed) return <CloudSun size={size} aria-hidden="true" />;
  return (
    <img src={`${uri}.svg`} width={size} height={size} alt={alt} onError={() => setFailed(true)} />
  );
}

/**
 * Today's weather at the farm (Google Weather API through a Cloud Function), with a
 * factual rain warning. Never advises when to spray: it points to the label's own
 * rainfast time instead.
 */
export function WeatherCard({ records, isOnline }: Props) {
  const [manual, setManual] = useState<LatLon | null>(null);
  const loc = manual ?? farmLocation(records);
  const [weather, setWeather] = useState<FarmWeather | null>(null);
  const [locating, setLocating] = useState(false);
  const locKey = loc ? `${loc.lat.toFixed(3)},${loc.lon.toFixed(3)}` : '';

  useEffect(() => {
    if (!loc) return;
    let alive = true;
    void fetchFarmWeather(loc).then((w) => alive && setWeather(w));
    return () => {
      alive = false;
    };
    // Refetch when the place or the connection changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [locKey, isOnline]);

  if (!getFirebaseRuntime().configured) return null;

  if (!loc) {
    return (
      <section className="weather weather-empty">
        <MapPin size={20} aria-hidden="true" />
        <span>Add your farm's location to see today's weather and rain chance.</span>
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          disabled={locating || !('geolocation' in navigator)}
          onClick={() => {
            setLocating(true);
            navigator.geolocation.getCurrentPosition(
              (pos) => {
                const here = { lat: pos.coords.latitude, lon: pos.coords.longitude };
                saveFarmLocation(here);
                setManual(here);
                setLocating(false);
              },
              () => setLocating(false),
              { timeout: 8000 }
            );
          }}
        >
          <LocateFixed size={14} />
          {locating ? 'Finding you…' : 'Use my location'}
        </button>
      </section>
    );
  }

  if (!weather) {
    return isOnline ? (
      <section className="weather weather-empty" aria-busy="true">
        <CloudSun size={20} aria-hidden="true" />
        <span>Getting today's weather…</span>
      </section>
    ) : null;
  }

  const ageMin = Math.round((Date.now() - weather.fetchedAt) / 60000);
  const rainy = weather.rainChanceNext6h >= 40 || weather.rainMmNext6h >= 1;

  return (
    <section className="weather" aria-label="Weather at the farm">
      <div className="weather-now">
        <WeatherIcon uri={weather.icon} size={56} alt={weather.condition ?? 'Weather'} />
        <div>
          <strong className="weather-temp">
            {weather.tempC !== null ? Math.round(weather.tempC) : '–'}°
          </strong>
          <span className="weather-cond">{weather.condition ?? 'Now'}</span>
        </div>
        <ul className="weather-facts">
          <li>
            <Droplets size={14} aria-hidden="true" /> {weather.humidity ?? '–'}% humidity
          </li>
          <li>
            <Wind size={14} aria-hidden="true" /> {weather.windKph !== null ? Math.round(weather.windKph) : '–'} km/h
            wind
          </li>
          <li>
            <CloudRain size={14} aria-hidden="true" /> {weather.rainChanceNext6h}% rain, next 6 h
          </li>
        </ul>
      </div>

      {weather.hours.length > 0 && (
        <ol className="weather-hours">
          {weather.hours.slice(0, 8).map((h, i) => (
            <li key={h.time ?? i}>
              <span>{i === 0 ? 'Now' : hourLabel(h.time, weather.timeZone)}</span>
              <WeatherIcon uri={h.icon} size={26} alt="" />
              <strong>{h.tempC !== null ? Math.round(h.tempC) : '–'}°</strong>
              <small className={h.rainChance >= 40 ? 'is-wet' : ''}>{h.rainChance}%</small>
            </li>
          ))}
        </ol>
      )}

      {rainy && (
        <p className="weather-note">
          <CloudRain size={15} aria-hidden="true" />
          Rain is likely in the next 6 hours ({weather.rainChanceNext6h}%
          {weather.rainMmNext6h > 0 ? `, about ${weather.rainMmNext6h} mm` : ''}). Rain soon after
          spraying can wash a product off: check the rainfast time on its label.
        </p>
      )}

      {(!isOnline || ageMin > 35) && (
        <p className="weather-age">
          Last updated {ageMin < 60 ? `${ageMin} min` : `${Math.round(ageMin / 60)} h`} ago
        </p>
      )}
    </section>
  );
}
