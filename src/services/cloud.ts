import { getFunctions, httpsCallable, type Functions } from 'firebase/functions';
import { ensureGrowerUid, getFirebaseRuntime } from './firebase';
import type { LatLon } from './place';

let functions: Functions | null = null;

function fns(): Functions | null {
  const rt = getFirebaseRuntime();
  if (!rt.configured || !rt.app) return null;
  functions ??= getFunctions(rt.app, 'europe-west1');
  return functions;
}

// ---------------------------------------------------------------------------
// Weather (Google Weather API via the `weather` function)
// ---------------------------------------------------------------------------

export interface WeatherHour {
  time: string | null;
  tempC: number | null;
  rainChance: number;
  rainMm: number;
  icon: string | null;
}

export interface FarmWeather {
  timeZone: string | null;
  condition: string | null;
  icon: string | null;
  isDaytime: boolean;
  tempC: number | null;
  feelsLikeC: number | null;
  humidity: number | null;
  windKph: number | null;
  rainChanceNext6h: number;
  rainMmNext6h: number;
  hours: WeatherHour[];
  /** When this was fetched (ms since epoch), so a cached copy can say how old it is. */
  fetchedAt: number;
  location: LatLon;
}

const WEATHER_CACHE_KEY = 'haven_weather_v1';
const WEATHER_TTL_MS = 30 * 60 * 1000;

export function cachedWeather(): FarmWeather | null {
  try {
    const raw = localStorage.getItem(WEATHER_CACHE_KEY);
    return raw ? (JSON.parse(raw) as FarmWeather) : null;
  } catch {
    return null;
  }
}

/**
 * Current weather and the next 12 hours for the farm. Uses the cached copy when it is
 * fresh and for the same spot, or when there is no signal (the caller shows its age).
 */
export async function fetchFarmWeather(loc: LatLon): Promise<FarmWeather | null> {
  const cached = cachedWeather();
  const sameSpot =
    cached && Math.abs(cached.location.lat - loc.lat) < 0.01 && Math.abs(cached.location.lon - loc.lon) < 0.01;
  if (cached && sameSpot && (Date.now() - cached.fetchedAt < WEATHER_TTL_MS || !navigator.onLine)) {
    return cached;
  }
  const f = fns();
  if (!f || !navigator.onLine) return sameSpot ? cached : null;
  try {
    await ensureGrowerUid();
    const res = await httpsCallable<LatLon & Record<string, unknown>, Omit<FarmWeather, 'fetchedAt' | 'location'>>(
      f,
      'weather'
    )({ lat: loc.lat, lon: loc.lon });
    const weather: FarmWeather = { ...res.data, fetchedAt: Date.now(), location: loc };
    try {
      localStorage.setItem(WEATHER_CACHE_KEY, JSON.stringify(weather));
    } catch {
      /* storage full: show it this time without caching */
    }
    return weather;
  } catch (err) {
    console.warn('[HarvestSafe] Weather unavailable:', err);
    return sameSpot ? cached : null;
  }
}

// ---------------------------------------------------------------------------
// Read aloud (Cloud Text-to-Speech via the `speak` function)
// ---------------------------------------------------------------------------

let current: HTMLAudioElement | null = null;

export function stopSpeaking(): void {
  current?.pause();
  current = null;
  if ('speechSynthesis' in window) window.speechSynthesis.cancel();
}

/**
 * Read text aloud with Cloud Text-to-Speech when online; with no signal (or if the call
 * fails) use the phone's built-in voice instead. Resolves when playback finishes.
 */
export async function speakText(
  text: string,
  languageCode = 'en-GB'
): Promise<'cloud' | 'device' | 'none'> {
  stopSpeaking();
  const f = fns();
  if (f && navigator.onLine) {
    try {
      await ensureGrowerUid();
      const res = await httpsCallable<{ text: string; languageCode: string }, { audio: string }>(
        f,
        'speak'
      )({ text, languageCode });
      const audio = new Audio(`data:audio/mp3;base64,${res.data.audio}`);
      current = audio;
      await new Promise<void>((resolve, reject) => {
        audio.onended = () => resolve();
        audio.onerror = () => reject(new Error('playback failed'));
        void audio.play().catch(reject);
      });
      return 'cloud';
    } catch (err) {
      console.warn('[HarvestSafe] Cloud voice unavailable, using the device voice:', err);
    }
  }
  if ('speechSynthesis' in window) {
    await new Promise<void>((resolve) => {
      const u = new SpeechSynthesisUtterance(text);
      u.lang = languageCode;
      u.rate = 0.95;
      u.onend = () => resolve();
      u.onerror = () => resolve();
      window.speechSynthesis.speak(u);
    });
    return 'device';
  }
  return 'none';
}
