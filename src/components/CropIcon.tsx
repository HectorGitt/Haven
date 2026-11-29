import type { ReactNode } from 'react';
import {
  Apple,
  Banana,
  Bean,
  Carrot,
  Citrus,
  Grape,
  LeafyGreen,
  Sprout,
  Wheat,
  type LucideIcon,
} from 'lucide-react';

/**
 * Crop icons in one consistent line style (Lucide's 24px grid, 2px round strokes).
 * Lucide icons where the set has the crop; matching hand-drawn ones where it doesn't.
 * Replaces emoji, which look different on every phone and are missing on some.
 */

type Drawn = { kind: 'drawn'; paths: ReactNode };

const draw = (paths: ReactNode): Drawn => ({ kind: 'drawn', paths });

const DRAWN: Record<string, Drawn> = {
  tomato: draw(
    <>
      <circle cx="12" cy="14" r="7" />
      <path d="M12 7V4" />
      <path d="M8 6.5c1.5 1.6 6.5 1.6 8 0" />
    </>
  ),
  pepper: draw(
    <>
      {/* Bell pepper: square shoulders, lobed base. */}
      <path d="M8.5 8C6 8.5 5 11 5 14c0 4 2.3 7 4.3 7 1.1 0 1.6-.9 2.7-.9s1.6.9 2.7.9c2 0 4.3-3 4.3-7 0-3-1-5.5-3.5-6-1.2-.3-2.3.6-3.5.6S9.7 7.7 8.5 8z" />
      <path d="M12 8.6V6c0-1.4 1-2.6 2.5-3" />
      <path d="M12 12v6" />
    </>
  ),
  chili: draw(
    <>
      {/* A long curved chili with its stalk. */}
      <path d="M7.5 7.5c1 4.5 3.5 9 8.5 11.5 1.8.9 3.7 1 4-.1.3-.9-.9-1.9-2.4-3.2C14 12.5 12 9.5 11 6.5" />
      <path d="M7.5 7.5c.8-.9 2.3-1.4 3.5-1" />
      <path d="M8.8 6.8C8.3 5.2 8.8 3.8 10.2 3" />
    </>
  ),
  potato: draw(
    <>
      <path d="M6.5 8.5C8 5 15 4.5 17.5 7.5s2 8.5-1 11-10 2-11.5-1.5 0-5 1.5-8.5z" />
      <path d="M10 10h.01M14 13h.01M10 15h.01" />
    </>
  ),
  onion: draw(
    <>
      <path d="M12 3c0 3-6 5-6 10.5a6 6 0 0 0 12 0C18 8 12 6 12 3z" />
      <path d="M12 9c-1.5 2-2 4-2 6.5" />
      <path d="M10 21.5 9 23M14 21.5l1 1.5" />
    </>
  ),
  cucumber: draw(
    <>
      <path d="M5.2 17.2 17.2 5.2a2.8 2.8 0 0 1 4 4l-12 12a2.8 2.8 0 0 1-4-4z" />
      <path d="M10 15h.01M13 12h.01M16 9h.01" />
    </>
  ),
  watermelon: draw(
    <>
      <path d="M3 9h18a9 9 0 0 1-18 0z" />
      <path d="M6.5 9a5.5 5.5 0 0 0 11 0" />
      <path d="M10 12h.01M14 12h.01M12 14.5h.01" />
    </>
  ),
  maize: draw(
    <>
      <path d="M12 3c2.4 0 3.8 3.5 3.8 8s-1.4 8-3.8 8-3.8-3.5-3.8-8S9.6 3 12 3z" />
      <path d="M12 3v16M8.3 9h7.4M8.3 13h7.4" />
      <path d="M8.5 14C6 15 5 18 5 21c3 0 5.5-1 7-3M15.5 14c2.5 1 3.5 4 3.5 7-3 0-5.5-1-7-3" />
    </>
  ),
  okra: draw(
    <>
      <path d="M9.5 6.5C14 9 18 14 19.5 20.5 13 19.5 8 15.5 6.5 10.5c-.6-2.2.6-3.8 3-4z" />
      <path d="M9.5 6.5 8 3" />
      <path d="M8.5 9.5c2.5 3 5.5 6.5 10 10" />
    </>
  ),
  strawberry: draw(
    <>
      <path d="M12 8.5c4 0 7 2 7 5 0 3.8-4 7.5-7 7.5s-7-3.7-7-7.5c0-3 3-5 7-5z" />
      <path d="M8.5 6 12 8.5 15.5 6M12 8.5V4" />
      <path d="M9.5 13h.01M14.5 13h.01M12 16h.01" />
    </>
  ),
  eggplant: draw(
    <>
      {/* Garden egg / eggplant: a tilted, swelling fruit under a spiky cap. */}
      <path d="M14.5 8.5c2.6 1.9 3.4 5.6 1.6 8.8-1.9 3.4-6.2 4.9-9.2 3.3-2.9-1.5-2.9-5.3-.6-8.1 2.3-2.9 5.6-5.6 8.2-4z" />
      <path d="M14.5 8.5 12.2 7.6M14.5 8.5l.9-2.4M14.5 8.5l2.4.4M14.5 8.5l.2 2.5" />
      <path d="M15.4 6.1c.1-1.5 1-2.6 2.4-3.1" />
    </>
  ),
  yam: draw(
    <>
      {/* A knobbly tuber with root hairs. */}
      <path d="M6.5 19.5c-2.6-1.2-3-4.6-1-8.2S11 4.4 14.6 3.9c3.3-.4 4.8 2.2 3.3 5.2-1.4 2.9-3.6 5.9-6.2 8.4-1.8 1.7-3.4 2.8-5.2 2z" />
      <path d="M9 13l-1.8-1M12.5 9.5l-.8-1.8M13.5 14l1.8.9M7.5 17l-1.7.5" />
    </>
  ),
  cocoa: draw(
    <>
      <path d="M12 3c3.6 0 6 4 6 9s-2.4 9-6 9-6-4-6-9 2.4-9 6-9z" />
      <path d="M12 3v18M9 4.6c-1.2 3-1.2 11.8 0 14.8M15 4.6c1.2 3 1.2 11.8 0 14.8" />
    </>
  ),
};

const LUCIDE: Record<string, LucideIcon> = {
  apple: Apple,
  grape: Grape,
  banana: Banana,
  citrus: Citrus,
  orange: Citrus,
  beans: Bean,
  bean: Bean,
  cowpea: Bean,
  rice: Wheat,
  wheat: Wheat,
  sorghum: Wheat,
  cabbage: LeafyGreen,
  lettuce: LeafyGreen,
  carrot: Carrot,
};

const ALIASES: Record<string, string> = {
  'bell pepper': 'pepper',
  'chili pepper': 'chili',
  chilli: 'chili',
  corn: 'maize',
  'garden egg': 'eggplant',
  aubergine: 'eggplant',
  cassava: 'yam',
};

function resolve(crop: string): string {
  const key = crop.trim().toLowerCase();
  // "tomatoes", "grapes", "strawberries", "beans": try the plain plural endings in turn.
  const forms = [key, key.replace(/ies$/, 'y'), key.replace(/es$/, ''), key.replace(/s$/, '')];
  for (const k of forms) {
    const k2 = ALIASES[k] ?? k;
    if (DRAWN[k2] || LUCIDE[k2]) return k2;
  }
  return '';
}

interface Props {
  crop: string;
  size?: number;
  className?: string;
}

export function CropIcon({ crop, size = 16, className }: Props) {
  const key = resolve(crop);
  const common = { className: `crop-icon${className ? ` ${className}` : ''}`, 'aria-hidden': true as const };
  const Lucide = LUCIDE[key];
  if (Lucide) return <Lucide size={size} strokeWidth={2} {...common} />;
  const drawn = DRAWN[key];
  if (drawn) {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
        {...common}
      >
        {drawn.paths}
      </svg>
    );
  }
  return <Sprout size={size} strokeWidth={2} {...common} />;
}
