import { describe, expect, it } from "vitest";
import { campaignTriggerFields } from "../components/campaign-validation";
import {
  CAMPAIGN_TEMPLATES,
  getCampaignTemplate,
  getCampaignTemplateDraft,
  getCampaignTemplateSlugs,
} from "../lib/templates/campaign-templates";

describe("campaign templates", () => {
  it("preserves published URLs and includes the new examples", () => {
    expect(getCampaignTemplateSlugs()).toEqual([
      "dtc-product-link",
      "real-estate-lead-form",
      "fitness-plan",
      "course-webinar",
      "beauty-price-list",
      "restaurant-menu",
      "event-rsvp",
      "creator-media-kit",
      "quinteto-links-comentario",
      "quinteto-links-dm",
      "onde-tem-pagode-story",
    ]);
  });

  it("defines complete clone data for every template", () => {
    for (const template of CAMPAIGN_TEMPLATES) {
      expect(template.title.length).toBeGreaterThan(0);
      expect(template.title.length).toBeLessThanOrEqual(100);
      expect(template.goal).toBeTruthy();
      expect(template.keywords.length).toBeGreaterThanOrEqual(1);
      expect(template.dmMessage).toContain("{username}");
      expect(template.playbook.length).toBeGreaterThanOrEqual(4);
    }
  });

  it.each([
    ["quinteto-links-comentario", "specific", "MERCADO", false],
    ["quinteto-links-dm", "dm", "MERCADO", true],
    ["onde-tem-pagode-story", "story", "PAGODE", true],
  ] as const)("prefills the correct existing trigger for %s", (slug, scope, keyword, dmTriggerEnabled) => {
    const draft = getCampaignTemplateDraft(slug)!;
    expect(draft.triggerScope).toBe(scope);
    expect(draft.keywordText).toBe(keyword);
    expect(draft.dmMessage).toContain("{link}");
    expect(draft.example?.linkButton.length).toBeLessThanOrEqual(20);
    expect(campaignTriggerFields({
      triggerScope: draft.triggerScope, postId: null, postUrl: null, dmTriggerEnabled: false,
    })).toMatchObject({ postId: null, postUrl: null, matchAnyPost: false, dmTriggerEnabled });
  });

  it("includes the opening and follow buttons only in the Quinteto comment flow", () => {
    expect(getCampaignTemplateDraft("quinteto-links-comentario")?.example).toMatchObject({
      opening: { button: "Me envie o link" },
      follow: { button: "Já estou seguindo" },
    });
    for (const slug of ["quinteto-links-dm", "onde-tem-pagode-story"]) {
      const example = getCampaignTemplateDraft(slug)?.example;
      expect(example?.opening).toBeUndefined();
      expect(example?.follow).toBeUndefined();
    }
  });

  it("finds published templates and rejects unknown slugs", () => {
    expect(getCampaignTemplateDraft("dtc-product-link")).toMatchObject({
      name: "DTC Product Link Drop",
      triggerScope: "specific",
    });
    expect(getCampaignTemplate("missing-template")).toBeNull();
    expect(getCampaignTemplateDraft("missing-template")).toBeUndefined();
    expect(getCampaignTemplate(undefined)).toBeNull();
  });
});
