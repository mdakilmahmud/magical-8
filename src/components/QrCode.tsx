import qrcode from "qrcode-generator";
import { useMemo } from "react";

/** A QR code drawn as one SVG path, so it stays sharp at any size. */
export function QrCode({ value, label }: { value: string; label: string }) {
  const { path, size } = useMemo(() => {
    const qr = qrcode(0, "M");
    qr.addData(value);
    qr.make();
    const count = qr.getModuleCount();
    const quiet = 2;
    let d = "";

    for (let row = 0; row < count; row += 1) {
      for (let column = 0; column < count; column += 1) {
        if (qr.isDark(row, column)) d += `M${column + quiet} ${row + quiet}h1v1h-1z`;
      }
    }

    return { path: d, size: count + quiet * 2 };
  }, [value]);

  return (
    <svg className="qr-code" viewBox={`0 0 ${size} ${size}`} role="img" aria-label={label} shapeRendering="crispEdges">
      <rect width={size} height={size} fill="#fff" />
      <path d={path} fill="#17111e" />
    </svg>
  );
}
