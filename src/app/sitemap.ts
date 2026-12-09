import type { MetadataRoute } from "next";
import { SITE } from "@/lib/site";

export default function sitemap(): MetadataRoute.Sitemap {
  const at = new Date("2026-12-01");
  return [
    { url: `${SITE}/`, lastModified: at, changeFrequency: "weekly", priority: 1 },
    { url: `${SITE}/login`, lastModified: at, changeFrequency: "yearly", priority: 0.5 },
    { url: `${SITE}/contact`, lastModified: at, changeFrequency: "yearly", priority: 0.4 },
    { url: `${SITE}/privacy`, lastModified: at, changeFrequency: "yearly", priority: 0.3 },
    { url: `${SITE}/terms`, lastModified: new Date("2026-12-09"), changeFrequency: "yearly", priority: 0.3 },
  ];
}
