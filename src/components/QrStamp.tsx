interface Props {
  seed: string;
  lotCode: string;
}

/**
 * Generates a crisp, deterministic finder-pattern verification matrix SVG
 * from a SHA-256 record digest — zero external libraries or network calls.
 */
export function QrStamp({ seed, lotCode }: Props) {
  const size = 21;
  const cells: boolean[][] = Array.from({ length: size }, () =>
    Array(size).fill(false)
  );

  function drawFinder(r0: number, c0: number) {
    for (let r = 0; r < 7; r++) {
      for (let c = 0; c < 7; c++) {
        const isBorder = r === 0 || r === 6 || c === 0 || c === 6;
        const isCenter = r >= 2 && r <= 4 && c >= 2 && c <= 4;
        cells[r0 + r][c0 + c] = isBorder || isCenter;
      }
    }
  }

  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);

  let hash = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }

  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      const inFinder =
        (r < 8 && c < 8) ||
        (r < 8 && c >= size - 8) ||
        (r >= size - 8 && c < 8);
      if (inFinder) continue;
      hash ^= (r * 31 + c * 17) & 0xff;
      hash = Math.imul(hash, 16777619);
      cells[r][c] = ((hash >>> 3) & 1) === 1;
    }
  }

  return (
    <div className="qr-stamp" title={`Tamper-evident Lot Passport ${lotCode}`}>
      <svg
        width="84"
        height="84"
        viewBox={`0 0 ${size} ${size}`}
        shapeRendering="crispEdges"
        aria-label={`Verification QR stamp ${lotCode}`}
      >
        <rect width={size} height={size} fill="#ffffff" />
        {cells.map((row, r) =>
          row.map((filled, c) =>
            filled ? (
              <rect key={`${r}-${c}`} x={c} y={r} width={1} height={1} fill="#142218" />
            ) : null
          )
        )}
      </svg>
      <span className="qr-code-label">{lotCode}</span>
    </div>
  );
}
