import { useState } from 'react';

interface Props {
  src: string | null;
  alt: string;
  className?: string;
}

/**
 * A satellite image of a field that removes itself if it can't load (no signal, no key,
 * quota), so the drawn field underneath shows instead of a broken image.
 */
export function FieldPhoto({ src, alt, className }: Props) {
  const [failed, setFailed] = useState<string | null>(null);
  if (!src || failed === src) return null;
  return (
    <img
      className={className}
      src={src}
      alt={alt}
      loading="lazy"
      decoding="async"
      referrerPolicy="strict-origin-when-cross-origin"
      onError={() => setFailed(src)}
    />
  );
}
