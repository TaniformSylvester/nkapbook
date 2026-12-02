import type { MetadataRoute } from "next";
import { SITE } from "@/lib/site";

// Public pages are open to search engines; the app, admin, member links and APIs are not.
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [{ userAgent: "*", allow: "/", disallow: ["/app", "/admin", "/m/", "/api/", "/r/"] }],
    sitemap: `${SITE}/sitemap.xml`,
    host: SITE,
  };
}
