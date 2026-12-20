import { encode } from "uqr";

export function WifiCode({ value }: { value: string }) {
  let qr;
  try {
    qr = encode(value, { border: 4 });
  } catch {
    return <p role="alert">This network’s details are too long for a QR code.</p>;
  }
  const path = qr.data.flatMap((row, y) =>
    row.map((dark, x) => dark ? `M${x} ${y}h1v1h-1z` : "")
  ).join("");
  return (
    <svg role="img" aria-label="Scan to join this Wi-Fi network" shapeRendering="crispEdges"
      className="size-56 max-w-full bg-white" viewBox={`0 0 ${qr.size} ${qr.size}`}>
      <path d={path} fill="#000" />
    </svg>
  );
}
