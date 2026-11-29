/** Clean 3-letter agronomic crop codes for ledger tags (zero OS emojis). */
const CROP_CODES: Record<string, string> = {
  tomato: 'TOM',
  grape: 'VIN',
  strawberry: 'STR',
  apple: 'APL',
  pepper: 'PEP',
  'bell pepper': 'PEP',
  'chili pepper': 'CHL',
  chili: 'CHL',
  potato: 'POT',
  maize: 'MZE',
  corn: 'MZE',
  beans: 'LEG',
  bean: 'LEG',
  cowpea: 'CWP',
  cabbage: 'BRS',
  lettuce: 'LET',
  onion: 'ALL',
  cucumber: 'CUC',
  watermelon: 'MEL',
  okra: 'OKR',
  cassava: 'CSV',
  yam: 'YAM',
  cocoa: 'CCO',
  sorghum: 'SRG',
  'garden egg': 'EGG',
  eggplant: 'EGG',
};

export function cropCode(crop: string): string {
  const key = crop.trim().toLowerCase();
  return (
    CROP_CODES[key] ??
    CROP_CODES[key.replace(/s$/, '')] ??
    (key.slice(0, 3).toUpperCase() || 'CRP')
  );
}

/** Kept empty intentionally: Haven uses typographic labels, never cartoon OS emojis. */
export function cropGlyph(_crop: string): string {
  return '';
}
