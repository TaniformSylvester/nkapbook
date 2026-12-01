import type { Metadata, Viewport } from "next";
import { Bricolage_Grotesque, DM_Sans } from "next/font/google";
import { getT } from "@/i18n/server";
import { SITE } from "@/lib/site";
import "./globals.css";

const bricolage = Bricolage_Grotesque({ subsets: ["latin"], weight: ["600", "700"], variable: "--font-bricolage", display: "swap" });
const dmSans = DM_Sans({ subsets: ["latin"], weight: ["400", "500", "600"], variable: "--font-dmsans", display: "swap" });

export async function generateMetadata(): Promise<Metadata> {
  const { lang, t } = await getT();
  const L = t.landing;
  return {
    metadataBase: new URL(SITE),
    title: { default: L.seoTitle, template: "%s · NkapBook" },
    description: L.seoDescription,
    applicationName: "NkapBook",
    keywords: ["njangi", "tontine", "njangi app", "application tontine", "Cameroon", "Cameroun", "savings group", "contributions", "MoMo", "NkapBook"],
    // What WhatsApp, Facebook, LinkedIn and X show when someone shares a link.
    openGraph: {
      type: "website",
      siteName: "NkapBook",
      title: `NkapBook · ${t.meta.tagline}`,
      description: L.seoDescription,
      locale: lang === "fr" ? "fr_FR" : "en_GB",
      alternateLocale: lang === "fr" ? ["en_GB"] : ["fr_FR"],
      images: [{ url: "/og.png", width: 1200, height: 630, alt: L.imageAlt, type: "image/png" }],
    },
    twitter: { card: "summary_large_image", title: `NkapBook · ${t.meta.tagline}`, description: L.seoDescription, images: ["/og.png"] },
    manifest: "/manifest.webmanifest",
    icons: {
      icon: [
        { url: "/brand/favicon-32.png", sizes: "32x32", type: "image/png" },
        { url: "/brand/favicon-16.png", sizes: "16x16", type: "image/png" },
        { url: "/brand/nkapbook-symbol.svg", type: "image/svg+xml" },
      ],
      apple: "/icons/apple-touch-icon.png",
    },
    appleWebApp: { capable: true, title: "NkapBook", statusBarStyle: "default" },
    formatDetection: { telephone: false },
  };
}

export const viewport: Viewport = { themeColor: "#0B5D3B", width: "device-width", initialScale: 1 };

// Registers the service worker without shipping a client component.
const swScript = `if('serviceWorker' in navigator){addEventListener('load',function(){navigator.serviceWorker.register('/sw.js').catch(function(){})})}`;

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const { lang } = await getT();
  return (
    <html lang={lang === "pcm" ? "en-CM" : lang} className={`${bricolage.variable} ${dmSans.variable}`}>
      <body>
        {children}
        <script dangerouslySetInnerHTML={{ __html: swScript }} />
      </body>
    </html>
  );
}
