// Pure helpers for harvest-day reminders, kept apart from Firebase so they can be tested.

/** Same plot identity the app uses: plot name + crop, case-insensitive. */
export function plotKey(plot, crop) {
  return `${String(plot).trim().toLowerCase()}__${String(crop).trim().toLowerCase()}`;
}

/** "YYYY-MM-DD" and the hour (0-23) in a given IANA time zone. */
export function localDateAndHour(date, timeZone) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(date)
      .map((p) => [p.type, p.value])
  );
  return { date: `${parts.year}-${parts.month}-${parts.day}`, hour: Number(parts.hour) };
}

/**
 * Plots that become safe on `today`. A plot is only safe when its *strictest* record has
 * cleared, so a later spray on the same plot pushes the date back and must not trigger.
 */
export function plotsClearingOn(records, today) {
  const strictest = new Map();
  for (const r of records) {
    if (!r || !r.plot || !r.crop || !r.safeHarvestDate) continue;
    const key = plotKey(r.plot, r.crop);
    const prev = strictest.get(key);
    if (!prev || r.safeHarvestDate > prev.safeHarvestDate) strictest.set(key, r);
  }
  return [...strictest.values()]
    .filter((r) => r.safeHarvestDate === today)
    .map((r) => ({ plot: r.plot, crop: r.crop, restricted: Boolean(r.restrictedWarning) }));
}

/** The notification text. Export-barred lots say so: the label wait ending isn't the whole story. */
export function reminderText(plots) {
  if (plots.length === 0) return null;
  const names = plots.map((p) => `${p.plot} (${p.crop})`);
  const list = names.length <= 2 ? names.join(' and ') : `${names.slice(0, 2).join(', ')} and ${names.length - 2} more`;
  const restricted = plots.some((p) => p.restricted);
  return {
    title: plots.length === 1 ? `${plots[0].plot} is safe to harvest today` : `${plots.length} plots are safe to harvest today`,
    body: `${list}: the label waiting period ends today.${
      restricted ? ' Some lots still have an export restriction; check Haven before you ship.' : ''
    }`,
  };
}
