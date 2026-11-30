import { ImageResponse } from "next/og";

export const runtime = "edge";

const SIZES = new Set([96, 180, 192, 512]);

/** The logo as a PNG at the sizes phones need. `?maskable=1` leaves room so round or squircle masks do not cut it. */
export async function GET(req: Request, { params }: { params: { size: string } }) {
  const size = Number(params.size);
  if (!SIZES.has(size)) return new Response("Not found", { status: 404 });
  const q = new URL(req.url).searchParams;
  const maskable = q.get("maskable") === "1";
  // The Android status-bar badge: white shapes on a transparent ground (the system tints it).
  const badge = q.get("badge") === "1";
  const logo = Math.round(size * (badge ? 0.9 : maskable ? 0.56 : 0.78));
  const ink = badge ? "#fff" : null;
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${logo}" height="${logo}" viewBox="0 0 34 34">` +
    `<circle cx="9" cy="17" r="5" fill="#fff"/>` +
    `<path d="M17 8a12 12 0 0 1 0 18" fill="none" stroke="${ink ?? "#06B6D4"}" stroke-width="3" stroke-linecap="round"/>` +
    `<path d="M23 3.5a19 19 0 0 1 0 27" fill="none" stroke="${ink ?? "#10B981"}" stroke-width="3" stroke-linecap="round" opacity=".9"/></svg>`;
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background: badge ? "transparent" : "#0F172A", borderRadius: maskable || size === 180 || badge ? 0 : Math.round(size * 0.235) }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img alt="" width={logo} height={logo} src={`data:image/svg+xml;base64,${btoa(svg)}`} />
      </div>
    ),
    { width: size, height: size, headers: { "cache-control": "public, max-age=86400" } }
  );
}
