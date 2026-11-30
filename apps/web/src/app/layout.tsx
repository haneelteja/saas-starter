import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import "./globals.css";
import { Toaster } from "@/components/Toaster";
import { GlobalErrorListeners } from "@/components/GlobalErrorListeners";
import { PwaSetup } from "@/components/PwaSetup";
import { APP_NAME, APP_TAGLINE } from "@/lib/appInfo";

// Type pairing (see DESIGN.md): IBM Plex Sans for everything people read and
// operate (legible at table sizes, true tabular figures), Bricolage Grotesque
// for page and section headings only, IBM Plex Mono for codes and tokens.
// Self-hosted (src/fonts, SIL Open Font License), so builds never depend on
// downloading from Google Fonts.
const body = localFont({
  src: [
    { path: "../fonts/ibm-plex-sans-latin-400-normal.woff2", weight: "400", style: "normal" },
    { path: "../fonts/ibm-plex-sans-latin-500-normal.woff2", weight: "500", style: "normal" },
    { path: "../fonts/ibm-plex-sans-latin-600-normal.woff2", weight: "600", style: "normal" },
    { path: "../fonts/ibm-plex-sans-latin-700-normal.woff2", weight: "700", style: "normal" },
  ],
  variable: "--font-body",
  display: "swap",
  fallback: ["system-ui", "Segoe UI", "Arial", "sans-serif"],
});
// Accented Latin (Polish, Turkish, Vietnamese names…) and the rupee sign live
// in a second file. It's listed first in the font stack but limited to those
// characters (unicode-range), so the browser fetches it only when a page
// shows one of them, and they never fall through to a system font.
const bodyExt = localFont({
  src: [
    { path: "../fonts/ibm-plex-sans-latin-ext-400-normal.woff2", weight: "400", style: "normal" },
    { path: "../fonts/ibm-plex-sans-latin-ext-500-normal.woff2", weight: "500", style: "normal" },
    { path: "../fonts/ibm-plex-sans-latin-ext-600-normal.woff2", weight: "600", style: "normal" },
    { path: "../fonts/ibm-plex-sans-latin-ext-700-normal.woff2", weight: "700", style: "normal" },
  ],
  variable: "--font-body-ext",
  display: "swap",
  preload: false,
  adjustFontFallback: false,
  fallback: [],
  declarations: [{ prop: "unicode-range", value: "U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF" }],
});
const display = localFont({
  src: "../fonts/bricolage-grotesque-latin-wght-normal.woff2",
  weight: "200 800",
  variable: "--font-heading",
  display: "swap",
  fallback: ["system-ui", "Segoe UI", "Arial", "sans-serif"],
});
const mono = localFont({
  src: [
    { path: "../fonts/ibm-plex-mono-latin-400-normal.woff2", weight: "400", style: "normal" },
    { path: "../fonts/ibm-plex-mono-latin-500-normal.woff2", weight: "500", style: "normal" },
  ],
  variable: "--font-code",
  display: "swap",
  preload: false,
  fallback: ["ui-monospace", "Consolas", "monospace"],
});

export const metadata: Metadata = {
  title: `${APP_NAME} · ${APP_TAGLINE}`,
  applicationName: APP_NAME,
  // The install manifest is app/manifest.ts, linked automatically.
  icons: { apple: "/pwa-icon/180" },
  appleWebApp: { capable: true, title: APP_NAME, statusBarStyle: "default" },
};

export const viewport: Viewport = {
  themeColor: "#0f172a",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${body.variable} ${bodyExt.variable} ${display.variable} ${mono.variable}`} suppressHydrationWarning>
      <head>
        {/* Applies the saved theme before first paint (no flash). "system"
            follows the OS and keeps following it while the page is open. */}
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var t=localStorage.getItem("app:theme")||"system";var m=window.matchMedia("(prefers-color-scheme: dark)");var apply=function(){var r=t==="system"?(m.matches?"dark":"light"):t;document.documentElement.setAttribute("data-theme",r);};apply();if(m.addEventListener)m.addEventListener("change",function(){try{if((localStorage.getItem("app:theme")||"system")==="system")apply();}catch(e){}});}catch(e){}})();`,
          }}
        />
      </head>
      <body>
        {children}
        <Toaster />
        <GlobalErrorListeners />
        <PwaSetup />
      </body>
    </html>
  );
}
