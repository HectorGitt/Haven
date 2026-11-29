export interface RainFactResult {
  sprayDate: string;
  rainMm3h: number;
  rainMm24h: number;
}

/**
 * Fetches factual historical/recent hourly precipitation (in mm) at the field's GPS
 * coordinates on `sprayDate` from Open-Meteo (free, open, no API key required).
 *
 * IMPORTANT: Never invents product-specific rainfastness thresholds. Only reports
 * measured/modeled weather facts so the grower can check their physical bottle label.
 */
export async function fetchFieldRainFact(
  gpsCoords: string,
  sprayDate: string
): Promise<RainFactResult | null> {
  if (!navigator.onLine) return null;
  const parts = gpsCoords.split(',').map((s) => parseFloat(s.trim()));
  if (parts.length !== 2 || parts.some((n) => Number.isNaN(n))) return null;
  const [lat, lon] = parts;
  if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return null;

  try {
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(4)}&longitude=${lon.toFixed(4)}&hourly=precipitation&past_days=14&forecast_days=2&timezone=auto`;
    const res = await fetch(url);
    if (!res.ok) return null;
    const data = (await res.json()) as {
      hourly?: { time?: string[]; precipitation?: number[] };
    };
    const times = data.hourly?.time ?? [];
    const precip = data.hourly?.precipitation ?? [];
    if (times.length === 0 || times.length !== precip.length) return null;

    let rainMm3h = 0;
    let rainMm24h = 0;
    let matchedDay = false;

    for (let i = 0; i < times.length; i++) {
      const t = times[i]; // "YYYY-MM-DDTHH:00"
      if (!t.startsWith(sprayDate)) continue;
      matchedDay = true;
      const val = Number(precip[i] ?? 0);
      if (Number.isNaN(val)) continue;
      rainMm24h += val;
      const hour = parseInt(t.slice(11, 13), 10);
      // Standard morning spray window (08:00 - 11:00 local)
      if (hour >= 8 && hour <= 10) {
        rainMm3h += val;
      }
    }

    if (!matchedDay) return null;
    return {
      sprayDate,
      rainMm3h: Math.round(rainMm3h * 10) / 10,
      rainMm24h: Math.round(rainMm24h * 10) / 10,
    };
  } catch {
    return null;
  }
}
