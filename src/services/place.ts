import type { PlotSafetySummary, SprayRecord } from '../types';

export interface LatLon {
  lat: number;
  lon: number;
}

const env: Record<string, string | undefined> =
  (import.meta as unknown as { env?: Record<string, string | undefined> }).env ?? {};

/** Browser key restricted to the Maps Static API and Haven's own sites. */
const MAPS_BROWSER_KEY = env.VITE_MAPS_BROWSER_KEY || '';

const SAVED_LOCATION_KEY = 'haven_farm_location_v1';

/** Parse a stored "lat, lon" pin. */
export function parseLatLon(value?: string | null): LatLon | null {
  if (!value) return null;
  const [lat, lon] = value.split(',').map((s) => parseFloat(s.trim()));
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return null;
  return { lat, lon };
}

/** A plot's pin: the newest spray on it that recorded GPS. */
export function plotLocation(plot: PlotSafetySummary, records: SprayRecord[]): LatLon | null {
  const own = parseLatLon(plot.latestRecord.gpsCoords);
  if (own) return own;
  const key = `${plot.plot.trim().toLowerCase()}__${plot.crop.trim().toLowerCase()}`;
  const pinned = records
    .filter((r) => `${r.plot.trim().toLowerCase()}__${r.crop.trim().toLowerCase()}` === key)
    .sort((a, b) => b.sprayDate.localeCompare(a.sprayDate))
    .map((r) => parseLatLon(r.gpsCoords))
    .find(Boolean);
  return pinned ?? null;
}

/** Where the farm is, for weather: the latest pinned spray, or a location the farmer shared. */
export function farmLocation(records: SprayRecord[]): LatLon | null {
  const pinned = [...records]
    .sort((a, b) => b.sprayDate.localeCompare(a.sprayDate))
    .map((r) => parseLatLon(r.gpsCoords))
    .find(Boolean);
  if (pinned) return pinned;
  try {
    return parseLatLon(localStorage.getItem(SAVED_LOCATION_KEY));
  } catch {
    return null;
  }
}

export function saveFarmLocation(loc: LatLon): void {
  try {
    localStorage.setItem(SAVED_LOCATION_KEY, `${loc.lat.toFixed(4)}, ${loc.lon.toFixed(4)}`);
  } catch {
    /* private mode: the location just isn't remembered */
  }
}

export function hasSatelliteImagery(): boolean {
  return Boolean(MAPS_BROWSER_KEY);
}

/**
 * A satellite image of the field around a pin (Maps Static API). Returns null with no key
 * or no signal; callers then keep the drawn field.
 */
export function satelliteImageUrl(
  loc: LatLon,
  opts: { width: number; height: number; zoom?: number }
): string | null {
  if (!MAPS_BROWSER_KEY || (typeof navigator !== 'undefined' && !navigator.onLine)) return null;
  const params = new URLSearchParams({
    center: `${loc.lat.toFixed(5)},${loc.lon.toFixed(5)}`,
    zoom: String(opts.zoom ?? 17),
    size: `${Math.min(640, Math.round(opts.width))}x${Math.min(640, Math.round(opts.height))}`,
    scale: '2',
    maptype: 'satellite',
    key: MAPS_BROWSER_KEY,
  });
  return `https://maps.googleapis.com/maps/api/staticmap?${params.toString()}`;
}
