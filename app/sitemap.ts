import type { MetadataRoute } from "next";
import { getBaseUrl } from "@/lib/env";
import { getCampaignTemplateSlugs } from "@/lib/templates/campaign-templates";

const publicPages = [
  "/",
  "/pricing",
  "/templates",
  "/docs/mcp",
  "/comment-link-automation",
  "/instagram-comment-to-dm-templates",
  "/instagram-dm-automation-agencies",
  "/manychat-alternative",
  "/privacy",
  "/terms",
  "/data-deletion",
];

export default function sitemap(): MetadataRoute.Sitemap {
  const baseUrl = getBaseUrl();
  const templatePages = getCampaignTemplateSlugs().map((slug) => `/templates/${slug}`);

  return [...publicPages, ...templatePages].map((path) => ({ url: new URL(path, baseUrl).href }));
}
