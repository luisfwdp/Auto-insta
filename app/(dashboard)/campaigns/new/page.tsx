import CampaignBuilder from "@/components/campaign-builder";
import { getCampaignTemplateDraft } from "@/lib/templates/campaign-templates";

export default async function NewCampaignPage({
  searchParams,
}: {
  searchParams: Promise<{ template?: string }>;
}) {
  const { template } = await searchParams;
  const draft = getCampaignTemplateDraft(template);
  return <CampaignBuilder key={draft?.name} mode="new" templateDraft={draft} />;
}
