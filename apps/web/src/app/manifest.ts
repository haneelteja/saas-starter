import type { MetadataRoute } from "next";
import { APP_NAME, APP_TAGLINE } from "@/lib/appInfo";

/** Makes the site installable on a phone ("Add to Home screen") and gives the installed app its name, colours and icons. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: APP_NAME,
    short_name: APP_NAME.slice(0, 12),
    description: APP_TAGLINE,
    id: "/",
    start_url: "/dashboard",
    scope: "/",
    display: "standalone",
    background_color: "#e8edf4",
    theme_color: "#0f172a",
    icons: [
      { src: "/pwa-icon/192", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/pwa-icon/512", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/pwa-icon/512?maskable=1", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
