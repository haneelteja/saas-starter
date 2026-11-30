/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  transpilePackages: ["@app/core"],
  // The app uses no next/image; disabling the optimizer removes the
  // /_next/image endpoint several unpatched Next 14 advisories target.
  images: { unoptimized: true },
  async headers() {
    return [
      // The service worker must always be fetched fresh, or a fix never reaches phones that already have it.
      { source: "/sw.js", headers: [{ key: "Cache-Control", value: "no-cache, no-store, must-revalidate" }, { key: "Content-Type", value: "application/javascript; charset=utf-8" }] },
    ];
  },
};

export default nextConfig;
