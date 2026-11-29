import { useMemo } from 'react';
import qrcode from 'qrcode-generator';

interface Props {
  /** The text the QR encodes, normally the public /verify/{id} URL. */
  value: string;
  /** Short human-readable code printed under the symbol. */
  label?: string;
  /** Rendered width and height in CSS pixels. */
  size?: number;
}

/**
 * A real, scannable QR code (error correction M) drawn as a single SVG path.
 * Generated on the device, so it also works offline.
 */
export function QrStamp({ value, label, size = 112 }: Props) {
  const { path, count } = useMemo(() => {
    const qr = qrcode(0, 'M');
    qr.addData(value);
    qr.make();
    const n = qr.getModuleCount();
    let d = '';
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        if (qr.isDark(r, c)) d += `M${c} ${r}h1v1h-1z`;
      }
    }
    return { path: d, count: n };
  }, [value]);

  // 4-module quiet zone, as the QR spec asks, so phone cameras lock on reliably.
  const quiet = 4;
  const box = count + quiet * 2;

  return (
    <div className="qr-stamp" title={value}>
      <svg
        width={size}
        height={size}
        viewBox={`${-quiet} ${-quiet} ${box} ${box}`}
        shapeRendering="crispEdges"
        role="img"
        aria-label={label ? `QR code for ${label}` : 'QR code'}
      >
        <rect x={-quiet} y={-quiet} width={box} height={box} fill="#ffffff" />
        <path d={path} fill="#142218" />
      </svg>
      {label && <span className="qr-code-label">{label}</span>}
    </div>
  );
}
