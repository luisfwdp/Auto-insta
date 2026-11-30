import { useState } from "react";
import { Alert, Image, Share, View } from "react-native";
import * as DocumentPicker from "expo-document-picker";
import { File } from "expo-file-system";
import { campaignTriggerFields, validateCampaignDraft, type CampaignDraft, type TriggerScope } from "@/components/campaign-validation";
import { storyIdFromPermalink } from "@/lib/automation/story-reply-scoping";
import { createI18n } from "@/lib/i18n";
import { CAMPAIGN_TEMPLATES, type CampaignTemplate } from "@/lib/templates/campaign-templates";
import { parseCsv } from "@/lib/utils/csv";
import type { ImportRow } from "@/lib/import-queue";
import { accountsPath, endpoint, type Account, type AccountsResponse, type Api } from "./api";
import type { ScreenProps } from "./App";
import { AccountChoice } from "./dashboard";
import { Body, Button, Card, Choices, Field, Label, QueryNotice, Screen, Toggle, styles, useAction, useQuery } from "./ui";

type Link = { id: string; label: string | null; destinationUrl: string; trackedUrl: string };
type Campaign = {
  id: string; name: string; goal: string | null; instagramAccountId: string; isActive: boolean; matchAnyWord: boolean;
  postId: string | null; postUrl: string | null; matchAnyPost: boolean; pendingNextReel: boolean; directMessageSince?: string | null;
  dmTriggerEnabled: boolean; wholeWordMatch: boolean; keywords: string[]; dmMessage: string;
  openingDmEnabled: boolean; openingDmMessage: string | null; openingDmButtonLabel: string | null;
  publicReplyEnabled: boolean; publicReplyMessages: string[]; publicReplyMessage: string | null;
  requireFollow: boolean; followPromptMessage: string | null; followPromptButtonLabel: string | null;
  followUpEnabled: boolean; followUpMessage: string | null; followUpDelayMinutes: number;
  linkButtonLabel: string | null; reportShareEnabled: boolean; reportUrl: string | null; trackedLinks: Link[];
  instagramAccount?: { username: string };
  analytics: { sent: number; skipped: number; failed: number; clicks: number; ctr: number };
};
type Post = { id: string; caption?: string; permalink?: string; thumbnail_url?: string; media_url?: string };
type Mode = "list" | "detail" | "edit" | "new" | "leads" | "import" | "templates";
const pt = createI18n("pt-BR");

export function Campaigns({ api, session, go }: ScreenProps) {
  const [account, setAccount] = useState("all");
  const [mode, setMode] = useState<Mode>("list");
  const [id, setId] = useState("");
  const [filter, setFilter] = useState("");
  const [status, setStatus] = useState("all");
  const [queue, setQueue] = useState<ImportRow[]>([]);
  const [template, setTemplate] = useState<CampaignTemplate | undefined>();
  const query = useQuery<Campaign[]>(api, endpoint("/api/automations", { instagramAccountId: account }), 30_000);
  const accountsQuery = useQuery<AccountsResponse>(api, accountsPath);
  const accounts = accountsQuery.data?.instagramAccounts ?? [];
  const selected = query.data?.find(item => item.id === id);
  const manage = session.workspace.role !== "MEMBER";
  const back = () => { setMode("list"); query.refresh(); };

  if (mode === "templates" && manage) return <Screen title="Modelos de campanha">
    <Button label="‹ Campanhas" secondary onPress={back} />
    {CAMPAIGN_TEMPLATES.map(item => <Card key={item.slug}>
      <Label>{item.title}</Label><Body>{item.summary}</Body><Body>{item.outcome}</Body>
      {item.playbook.map(step => <Body key={step}>{step}</Body>)}
      <Button label="Usar modelo" onPress={() => { setQueue([]); setTemplate(item); setMode("new"); }} />
    </Card>)}
  </Screen>;
  if (mode === "import" && manage) return <ImportCampaigns back={back} next={rows => { setQueue(rows); setTemplate(undefined); setMode("new"); }} />;
  if (mode === "new" && manage) return <CampaignForm key={queue.length} api={api} accounts={accounts} imported={queue[0]}
    remaining={queue.length} template={template} defaultAccount={account} back={back} onSaved={() => {
      query.refresh();
      if (queue.length > 1) setQueue(queue.slice(1));
      else { setQueue([]); setMode("list"); }
    }} />;
  if (mode === "edit" && selected && manage) return <CampaignForm key={id} api={api} accounts={accounts}
    item={selected} back={() => setMode("detail")} onSaved={() => { query.refresh(); setMode("detail"); }} />;
  if (mode === "leads" && manage) return <Leads api={api} id={id} back={() => setMode("detail")} />;
  if (mode === "detail" && selected) return <CampaignDetail key={id} api={api} item={selected} manage={manage}
    back={back} refresh={query.refresh} edit={() => setMode("edit")} leads={() => setMode("leads")} />;

  const filtered = query.data?.filter(item => (status === "all" || (status === "active") === item.isActive) &&
    [item.name, ...item.keywords, item.instagramAccount?.username].some(value => value?.toLowerCase().includes(filter.trim().toLowerCase()))) ?? [];
  return <Screen title="Campanhas" refresh={query.refresh} refreshing={query.loading}>
    <QueryNotice {...accountsQuery} retry={accountsQuery.refresh} />
    <AccountChoice value={account} onChange={setAccount} accounts={accounts} all />
    {manage && accounts.length ? <View style={styles.choices}>
      <Button label="Nova campanha" onPress={() => { setQueue([]); setTemplate(undefined); setMode("new"); }} />
      <Button label="Modelos" secondary onPress={() => setMode("templates")} />
      <Button label="Importar CSV" secondary onPress={() => setMode("import")} />
    </View> : null}
    {accountsQuery.data && !accounts.length && manage ? <Button label="Conectar Instagram" onPress={() => go("settings")} /> : null}
    <Field label="Buscar campanha" value={filter} onChangeText={setFilter} />
    <Choices value={status} onChange={setStatus} options={[{ value: "all", label: "Todas" },
      { value: "active", label: "Ativas" }, { value: "paused", label: "Pausadas" }]} />
    <QueryNotice {...query} retry={query.refresh} />
    {query.data && !filtered.length ? <Body>Nenhuma campanha encontrada.</Body> : null}
    {filtered.map(item => <Card key={item.id}>
      <Label>{item.name}</Label>
      <Body>{item.isActive ? "Ativa" : "Pausada"}{item.instagramAccount ? ` · @${item.instagramAccount.username}` : ""}</Body>
      <Body>{item.analytics.sent} envios · {item.analytics.clicks} cliques</Body>
      <Button label="Ver campanha" secondary onPress={() => { setId(item.id); setMode("detail"); }} />
    </Card>)}
  </Screen>;
}

function CampaignDetail({ api, item, manage, back, edit, leads, refresh }: {
  api: Api; item: Campaign; manage: boolean; back: () => void; edit: () => void; leads: () => void; refresh: () => void;
}) {
  const action = useAction();
  const resource = endpoint("/api/automations", { id: item.id });
  const update = (body: object) => void action.run(async () => { await api(resource, { method: "PATCH", body }); refresh(); });
  return <Screen title={item.name} subtitle={item.goal ?? undefined}>
    <Button label="‹ Campanhas" secondary onPress={back} />
    <Card><Label>{item.isActive ? "Campanha ativa" : "Campanha pausada"}</Label>
      <Body>{item.analytics.sent} envios · {item.analytics.failed} falhas · {item.analytics.skipped} ignorados</Body>
      <Body>{item.analytics.clicks} cliques · {item.analytics.ctr}% de taxa de cliques</Body>
      <Body>{item.matchAnyWord ? "Qualquer palavra" : item.keywords.join(", ")}</Body>
      <Body>{item.dmMessage}</Body>
    </Card>
    {item.trackedLinks.map(link => <Card key={link.id}><Label>{link.label || "Link rastreado"}</Label>
      <Body>{link.destinationUrl}</Body>
      <Button label="Compartilhar link" secondary onPress={() => void action.run(async () => { await Share.share({ message: link.trackedUrl }); })} />
    </Card>)}
    {item.reportShareEnabled && item.reportUrl ? <Button label="Compartilhar relatório" secondary
      onPress={() => void action.run(async () => { if (item.reportUrl) await Share.share({ message: item.reportUrl }); })} /> : null}
    {manage ? <>
      <Button label="Editar campanha" onPress={edit} disabled={action.busy} />
      <Button label="Leads e formulários" secondary onPress={leads} />
      <Toggle label="Relatório público" value={item.reportShareEnabled} disabled={action.busy} onChange={reportShareEnabled => update({ reportShareEnabled })} />
      <Toggle label="Campanha ativa" value={item.isActive} disabled={action.busy} onChange={isActive => update({ isActive })} />
      <Button label="Duplicar campanha" secondary disabled={action.busy} onPress={() => void action.run(async () => {
        await api(endpoint("/api/automations/duplicate", { id: item.id }), { method: "POST" }); back();
      })} />
      <Button label="Excluir campanha" secondary disabled={action.busy} onPress={() => Alert.alert("Excluir campanha?", item.name,
        [{ text: "Cancelar", style: "cancel" }, { text: "Excluir", style: "destructive", onPress: () => void action.run(async () => {
          await api(resource, { method: "DELETE" }); back();
        }) }])} />
    </> : null}
    {action.error ? <Body error>{action.error}</Body> : null}
  </Screen>;
}

function initialDraft(item: Campaign | undefined, selectedAccountId: string, imported?: ImportRow, template?: CampaignTemplate): CampaignDraft {
  return {
    selectedAccountId: item?.instagramAccountId ?? selectedAccountId,
    triggerScope: item?.directMessageSince ? "dm" : storyIdFromPermalink(item?.postUrl) ? "story" : item?.matchAnyPost ? "any" : item?.pendingNextReel ? "next" : "specific",
    postId: item?.postId ?? null, postUrl: item?.postUrl ?? null, matchMode: item?.matchAnyWord ? "any" : "specific",
    keywords: item?.keywords ?? imported?.keywords ?? template?.keywords ?? [], name: item?.name ?? imported?.name ?? template?.title ?? "",
    dmMessage: item?.dmMessage ?? imported?.dmMessage ?? template?.dmMessage ?? "",
    openingDmEnabled: item?.openingDmEnabled ?? Boolean(imported?.openingDmMessage),
    openingDmMessage: item?.openingDmMessage ?? imported?.openingDmMessage ?? "",
    openingDmButtonLabel: item?.openingDmButtonLabel ?? imported?.openingDmButtonLabel ?? "",
    publicReplyEnabled: item?.publicReplyEnabled ?? Boolean(imported?.publicReply),
    publicReplyMessages: item?.publicReplyMessages?.length ? item.publicReplyMessages : [item?.publicReplyMessage ?? imported?.publicReply ?? ""],
    trackedDestinationUrl: item?.trackedLinks[0]?.destinationUrl ?? imported?.trackedUrl ?? "",
    secondaryDestinationUrl: item?.trackedLinks[1]?.destinationUrl ?? "", linkButtonLabel: item?.linkButtonLabel ?? "",
    secondaryButtonLabel: item?.trackedLinks[1]?.label ?? "",
    requireFollow: item?.requireFollow ?? false, followPromptMessage: item?.followPromptMessage ?? "",
    followPromptButtonLabel: item?.followPromptButtonLabel ?? "", followUpEnabled: item?.followUpEnabled ?? false,
    followUpMessage: item?.followUpMessage ?? "", followUpDelayMinutes: item?.followUpDelayMinutes ?? 0,
  };
}

function CampaignForm({ api, accounts, item, defaultAccount, imported, template, remaining, back, onSaved }: {
  api: Api; accounts: Account[]; item?: Campaign; defaultAccount?: string; imported?: ImportRow; template?: CampaignTemplate; remaining?: number; back: () => void; onSaved: () => void;
}) {
  const [draft, setDraft] = useState(() => initialDraft(item, accounts.find(account => account.id === defaultAccount)?.id ?? accounts[0]?.id ?? "", imported, template));
  const [keywords, setKeywords] = useState(draft.keywords.join(", "));
  const [reply, setReply] = useState(draft.publicReplyMessages.join("\n"));
  const [goal, setGoal] = useState(item?.goal ?? template?.goal ?? "");
  const [active, setActive] = useState(item?.isActive ?? false);
  const [dmTrigger, setDmTrigger] = useState(Boolean(item?.dmTriggerEnabled && !item.directMessageSince));
  const [wholeWordMatch, setWholeWordMatch] = useState(item?.wholeWordMatch ?? true);
  const [showPosts, setShowPosts] = useState(false);
  const [allPosts, setAllPosts] = useState(false);
  const [postFilter, setPostFilter] = useState("");
  const [step, setStep] = useState(0);
  const action = useAction();
  const posts = useQuery<Post[]>(api, draft.selectedAccountId && draft.triggerScope === "specific" && showPosts ?
    endpoint("/api/instagram/posts", { instagramAccountId: draft.selectedAccountId, limit: "25", all: allPosts ? "true" : undefined }) : null);

  const set = <K extends keyof CampaignDraft>(key: K, value: CampaignDraft[K]) => setDraft(previous => ({ ...previous, [key]: value }));
  const field = (key: keyof CampaignDraft, label: string, multiline = false, maxLength?: number) =>
    <Field key={key} label={label} value={String(draft[key] ?? "")}
      onChangeText={value => setDraft(previous => ({ ...previous, [key]: value }))} maxLength={maxLength} multiline={multiline} />;
  const split = (text: string, delimiter: RegExp) => text.split(delimiter).map(value => value.trim()).filter(Boolean);
  const value = { ...draft, postUrl: draft.postUrl?.trim() || null, name: draft.name.trim(),
    keywords: split(keywords, /[,;]/), publicReplyMessages: split(reply, /\r?\n/) };
  const noPublicReply = draft.triggerScope === "story" || draft.triggerScope === "dm";

  async function next(save = false) {
    await action.run(async () => {
      const issue = validateCampaignDraft(value, step);
      if (issue) throw new Error(pt.t(issue));
      if (!save) { setStep(step + 1); return; }
      const trigger = campaignTriggerFields({ ...value, dmTriggerEnabled: dmTrigger });
      const payload = { ...trigger, name: value.name || "Campanha", goal: goal.trim() || null,
        instagramAccountId: value.selectedAccountId, directMessagesOnly: value.triggerScope === "dm",
        dmMessage: value.dmMessage.trim(), isActive: active, matchAnyWord: value.matchMode === "any", wholeWordMatch,
        keywords: value.matchMode === "any" ? [] : value.keywords,
        openingDmEnabled: value.triggerScope !== "story" && value.openingDmEnabled,
        openingDmMessage: value.openingDmMessage || null, openingDmButtonLabel: value.openingDmButtonLabel || null,
        publicReplyEnabled: !noPublicReply && value.publicReplyEnabled,
        publicReplyMessages: !noPublicReply && value.publicReplyEnabled ? value.publicReplyMessages : [],
        trackedDestinationUrl: value.trackedDestinationUrl.trim(), secondaryDestinationUrl: value.secondaryDestinationUrl.trim(),
        linkButtonLabel: value.linkButtonLabel.trim() || "Abrir link", secondaryButtonLabel: value.secondaryButtonLabel.trim() || "Abrir link",
        requireFollow: value.requireFollow, followPromptMessage: value.followPromptMessage || null,
        followPromptButtonLabel: value.followPromptButtonLabel || (value.requireFollow ? "Já segui" : null),
        followUpEnabled: value.followUpEnabled, followUpMessage: value.followUpMessage || null,
        followUpDelayMinutes: value.followUpEnabled ? value.followUpDelayMinutes : 0,
      };
      await api(endpoint("/api/automations", { id: item?.id }), { method: item ? "PATCH" : "POST", body: payload });
      onSaved();
    });
  }

  return <Screen title={item ? "Editar campanha" : "Nova campanha"} subtitle={imported ? `${remaining} campanha(s) para revisar` : undefined}>
    <Button label={step ? "‹ Etapa anterior" : "‹ Campanhas"} secondary disabled={action.busy} onPress={() => step ? setStep(step - 1) : back()} />
    {step === 0 ? <>
      <Label>Gatilho</Label>
      {!item ? <AccountChoice value={draft.selectedAccountId} accounts={accounts} onChange={id => setDraft(previous =>
        ({ ...previous, selectedAccountId: id, postId: null, postUrl: null }))} /> : null}
      <Choices value={draft.triggerScope} onChange={scope => {
        setDraft(previous => ({ ...previous, triggerScope: scope, postId: null, postUrl: null,
          matchMode: scope === "dm" ? "specific" : previous.matchMode,
          openingDmEnabled: scope === "story" ? false : previous.openingDmEnabled }));
        if (scope === "story" || scope === "dm") setActive(false);
      }} options={([
        { value: "specific", label: "Post ou Reel" }, { value: "any", label: "Qualquer post" }, { value: "next", label: "Próximo Reel" },
        { value: "story", label: "Story" }, { value: "dm", label: "DM com palavra-chave" },
      ] satisfies Array<{ value: TriggerScope; label: string }>)} />
      {draft.triggerScope === "story" ? <Field label="Link original do Story" value={draft.postUrl ?? ""} autoCapitalize="none" keyboardType="url"
        onChangeText={postUrl => setDraft(previous => ({ ...previous, postUrl, postId: storyIdFromPermalink(postUrl.trim()) }))} /> : null}
      {draft.triggerScope === "specific" ? <Card>
        {draft.postId ? <Body>Selecionado · {draft.postUrl || draft.postId}</Body> : null}
        <Button label={showPosts ? "Ocultar publicações" : "Selecionar publicação"} secondary onPress={() => setShowPosts(!showPosts)} />
        {showPosts ? <>
          <Field label="Buscar na legenda" value={postFilter} onChangeText={setPostFilter} />
          <Toggle label="Carregar biblioteca completa" value={allPosts} onChange={setAllPosts} />
          <QueryNotice {...posts} retry={posts.refresh} />
          {posts.data?.filter(post => (post.caption || "").toLowerCase().includes(postFilter.toLowerCase())).map(post => <Card key={post.id}>
            {(post.thumbnail_url ?? post.media_url)?.startsWith("https://") ?
              <Image source={{ uri: post.thumbnail_url ?? post.media_url }} style={{ width: "100%", height: 112, borderRadius: 8 }} accessibilityIgnoresInvertColors /> : null}
            <Button label={post.caption?.slice(0, 80) || "Selecionar publicação"} secondary={post.id !== draft.postId}
              onPress={() => { setDraft(previous => ({ ...previous, postId: post.id, postUrl: post.permalink ?? null })); setShowPosts(false); }} />
          </Card>)}
        </> : null}
      </Card> : null}
      {!noPublicReply ? <Toggle label="Aceitar palavra-chave também por DM" value={dmTrigger} onChange={setDmTrigger} /> : null}
      {draft.triggerScope !== "dm" ? <Toggle label="Qualquer palavra" value={draft.matchMode === "any"}
        onChange={selected => set("matchMode", selected ? "any" : "specific")} /> : null}
      {draft.matchMode === "specific" ? <>
        <Field label="Palavras-chave separadas por vírgulas" value={keywords} onChangeText={setKeywords} />
        <Toggle label="Corresponder palavra inteira" value={wholeWordMatch} onChange={setWholeWordMatch} />
      </> : null}
      {field("name", "Nome", false, 100)}
      <Field label="Objetivo" value={goal} onChangeText={setGoal} maxLength={120} />
    </> : null}
    {step === 1 ? <>
      <Label>Mensagens e links</Label>
      {field("dmMessage", "Mensagem direta", true, 1000)}
      <Button label="Inserir {link}" secondary onPress={() => { if (!draft.dmMessage.includes("{link}")) set("dmMessage", `${draft.dmMessage} {link}`.trim()); }} />
      {field("trackedDestinationUrl", "URL do link principal")}{field("linkButtonLabel", "Botão do link principal", false, 20)}
      {field("secondaryDestinationUrl", "URL do segundo link")}{field("secondaryButtonLabel", "Botão do segundo link", false, 20)}
      {draft.triggerScope !== "story" ? <Toggle label="Mensagem de abertura" value={draft.openingDmEnabled} onChange={selected => set("openingDmEnabled", selected)} /> : null}
      {draft.openingDmEnabled ? <>{field("openingDmMessage", "Texto de abertura", true, 1000)}{field("openingDmButtonLabel", "Botão de abertura", false, 64)}</> : null}
      {!noPublicReply ? <Toggle label="Responder publicamente" value={draft.publicReplyEnabled} onChange={selected => set("publicReplyEnabled", selected)} /> : null}
      {!noPublicReply && draft.publicReplyEnabled ? <Field label="Respostas públicas, uma por linha" multiline value={reply} onChangeText={setReply} /> : null}
      <Toggle label="Pedir para seguir" value={draft.requireFollow} onChange={selected => set("requireFollow", selected)} />
      {draft.requireFollow ? <>{field("followPromptMessage", "Mensagem para seguidores", true, 1000)}{field("followPromptButtonLabel", "Botão de confirmação", false, 20)}</> : null}
      <Toggle label="Enviar acompanhamento" value={draft.followUpEnabled} onChange={selected => set("followUpEnabled", selected)} />
      {draft.followUpEnabled ? <>
        {field("followUpMessage", "Mensagem de acompanhamento", true, 1000)}
        <Field label="Atraso em minutos" value={String(draft.followUpDelayMinutes)} keyboardType="number-pad"
          onChangeText={text => set("followUpDelayMinutes", Number(text))} />
      </> : null}
    </> : null}
    {step === 2 ? <Card>
      <Label>Prévia</Label><Body>{value.name || "Campanha"}</Body>
      {draft.openingDmEnabled ? <Body>{value.openingDmMessage} · {value.openingDmButtonLabel}</Body> : null}
      <Body>{value.dmMessage.replace("{link}", value.trackedDestinationUrl || "{link}")}</Body>
      {value.publicReplyEnabled && !noPublicReply ? <Body>{value.publicReplyMessages.join(" · ")}</Body> : null}
      <Toggle label="Ativar campanha ao salvar" value={active} onChange={setActive} disabled={action.busy} />
    </Card> : null}
    {action.error ? <Body error>{action.error}</Body> : null}
    <Button label={step === 2 ? "Salvar campanha" : "Continuar"} disabled={action.busy} onPress={() => void next(step === 2)} />
  </Screen>;
}

function ImportCampaigns({ next, back }: { next: (rows: ImportRow[]) => void; back: () => void }) {
  const [csv, setCsv] = useState("");
  const action = useAction();
  return <Screen title="Importar campanhas" subtitle="Use um CSV com as colunas keywords e dm_message. Revise cada campanha antes de salvar.">
    <Button label="‹ Campanhas" secondary onPress={back} />
    <Button label="Selecionar arquivo CSV" secondary disabled={action.busy} onPress={() => void action.run(async () => {
      const result = await DocumentPicker.getDocumentAsync({ type: ["text/csv", "text/plain", "application/vnd.ms-excel"], copyToCacheDirectory: true });
      if (result.canceled) return;
      const asset = result.assets[0];
      const file = new File(asset.uri);
      try {
        if (file.size > 512_000) throw new Error("Use um CSV de até 500 KB.");
        setCsv(await file.text());
      } finally { try { file.delete(); } catch {} }
    })} />
    <Field label="Ou cole o conteúdo CSV" value={csv} onChangeText={setCsv} multiline />
    {action.error ? <Body error>{action.error}</Body> : null}
    <Button label="Revisar campanhas" disabled={!csv.trim() || action.busy} onPress={() => void action.run(async () => {
      const rows = parseCsv(csv);
      if (!rows.length || rows.length > 200) throw new Error("O CSV deve ter de 1 a 200 campanhas.");
      next(rows.map((row, index) => {
        const keywords = (row.keywords ?? "").split(/[,;]/).map(value => value.trim()).filter(Boolean).slice(0, 10);
        const dmMessage = (row.dm_message ?? row.message ?? "").trim();
        if (!keywords.length || !dmMessage) throw new Error(`Confira as palavras-chave e a mensagem da linha ${index + 1}.`);
        return { keywords, dmMessage, name: row.name?.trim() ?? "", publicReply: row.public_reply?.trim() ?? "",
          trackedUrl: row.tracked_url?.trim() ?? "", openingDmMessage: row.opening_dm?.trim() ?? "",
          openingDmButtonLabel: row.opening_dm_button?.trim() ?? "" };
      }));
    })} />
  </Screen>;
}

type LeadsData = { links: { id: string; label: string | null; requireLead: boolean }[];
  leads: { id: string; createdAt: string; name?: string; email?: string; phone?: string }[]; nextCursor: string | null };
function Leads({ api, id, back }: { api: Api; id: string; back: () => void }) {
  const [pages, setPages] = useState<string[]>([]);
  const path = `/api/automations/${encodeURIComponent(id)}/leads`;
  const query = useQuery<LeadsData>(api, endpoint(path, { cursor: pages.at(-1) }), 0, true);
  const action = useAction();
  return <Screen title="Leads e formulários" refresh={query.refresh} refreshing={query.loading}>
    <Button label="‹ Campanha" secondary onPress={back} />
    <QueryNotice {...query} retry={query.refresh} />
    {query.data?.links.map(link => <Card key={link.id}>
      <Toggle label={link.label || "Pedir dados antes de abrir"} value={link.requireLead} disabled={action.busy} onChange={requireLead => void action.run(async () => {
        await api(path, { method: "PATCH", body: { requireLead, linkId: link.id }, raw: true }); query.refresh();
      })} />
    </Card>)}
    {query.data?.leads.length === 0 ? <Body>Nenhum lead nesta página.</Body> : null}
    {query.data?.leads.map(lead => <Card key={lead.id}>
      <Label>{lead.name || lead.email || "Lead"}</Label>
      <Body>{[lead.email, lead.phone].filter(Boolean).join(" · ")} · {new Date(lead.createdAt).toLocaleDateString("pt-BR")}</Body>
      <Button label="Excluir lead" secondary disabled={action.busy} onPress={() => Alert.alert("Excluir este lead?", undefined,
        [{ text: "Cancelar", style: "cancel" }, { text: "Excluir", style: "destructive", onPress: () => void action.run(async () => {
          await api(endpoint(path, { id: lead.id }), { method: "DELETE", raw: true }); query.refresh();
        }) }])} />
    </Card>)}
    {action.error ? <Body error>{action.error}</Body> : null}
    {pages.length ? <Button label="Página anterior" secondary onPress={() => setPages(pages.slice(0, -1))} /> : null}
    {query.data?.nextCursor ? <Button label="Próxima página" secondary onPress={() => {
      const cursor = query.data?.nextCursor;
      if (cursor) setPages([...pages, cursor]);
    }} /> : null}
  </Screen>;
}
