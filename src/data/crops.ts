/** A friendly glyph per crop, so plots are recognisable at a glance in the field. */
const CROP_GLYPHS: Record<string, string> = {
  tomato: '🍅',
  grape: '🍇',
  strawberry: '🍓',
  apple: '🍎',
  pepper: '🫑',
  'bell pepper': '🫑',
  'chili pepper': '🌶️',
  chili: '🌶️',
  potato: '🥔',
  maize: '🌽',
  corn: '🌽',
  beans: '🫘',
  bean: '🫘',
  cowpea: '🫘',
  cabbage: '🥬',
  lettuce: '🥬',
  onion: '🧅',
  cucumber: '🥒',
  watermelon: '🍉',
  okra: '🌿',
  cassava: '🌿',
  yam: '🍠',
  cocoa: '🍫',
  citrus: '🍊',
  orange: '🍊',
  banana: '🍌',
  rice: '🌾',
  wheat: '🌾',
};

export function cropGlyph(crop: string): string {
  const key = crop.trim().toLowerCase();
  return CROP_GLYPHS[key] ?? CROP_GLYPHS[key.replace(/s$/, '')] ?? '🌱';
}
