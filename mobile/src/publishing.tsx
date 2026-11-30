import { useState } from "react";
import { Alert, Platform, Pressable, Text, View } from "react-native";
import DateTimePicker from "@react-native-community/datetimepicker";
import * as DocumentPicker from "expo-document-picker";
import * as ImagePicker from "expo-image-picker";
import { File } from "expo-file-system";
import { fetch as uploadFetch } from "expo/fetch";
import { monthDays, publicationIsInMonth } from "@/lib/publishing/calendar";
import type { MediaAsset, PublishingBatch, ScheduledPublication } from "@/components/publishing/types";
import { accountsPath, endpoint, type Account, type AccountsResponse, type Api } from "./api";
import type { ScreenProps } from "./App";
import { AccountChoice } from "./dashboard";
import { Body, Button, Card, Choices, colors, errorMessage, Field, Label, QueryNotice, Screen, styles, Toggle, useAction, useQuery } from "./ui";

const mediaPath = "/api/publishing/media";
const publicationsPath = "/api/publishing/publications";
const batchesPath = "/api/publishing/batches";
const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || "America/Sao_Paulo";
const minutesAhead = (minutes: number) => new Date(Date.now() + minutes * 60_000);
const editStatuses = ["DRAFT", "SCHEDULED", "FAILED"];
const publicationStatus: Record<string, string> = { DRAFT: "Rascunho", SCHEDULED: "Agendado", QUEUED: "Na fila", PROCESSING: "Processando",
  PUBLISHED: "Publicado", FAILED: "Falhou", CANCELLED: "Cancelado", RUNNING: "Em andamento", PAUSED: "Pausado", COMPLETED: "Concluído" };
type Publication = ScheduledPublication & { instagramAccountId: string; reelMode?: "STANDARD" | "TRIAL"; metaContainerId?: string | null; collaborators?: string[] };
type MediaFile = { uri: string; name: string; mimeType?: string | null; size?: number; width?: number; height?: number; durationMs?: number; temporary?: boolean };
type Page = "calendar" | "media" | "batches" | "compose" | "batchForm" | "batchDetail";

function DateField({ label, value, onChange }: { label: string; value: Date; onChange: (value: Date) => void }) {
  const [mode, setMode] = useState<"date" | "time" | null>(null);
  return <View style={styles.field}>
    <Label>{label}</Label><Body>{value.toLocaleString("pt-BR")} · {timeZone}</Body>
    <View style={styles.choices}>
      <Button label="Alterar data" secondary onPress={() => setMode(mode === "date" ? null : "date")} />
      <Button label="Alterar hora" secondary onPress={() => setMode(mode === "time" ? null : "time")} />
    </View>
    {mode ? <DateTimePicker accessibilityLabel={label} value={value} mode={mode} themeVariant="dark"
      onDismiss={() => setMode(null)} onValueChange={(_event, date) => {
        if (Platform.OS === "android") setMode(null);
        const next = new Date(value);
        if (mode === "date") next.setFullYear(date.getFullYear(), date.getMonth(), date.getDate());
        else next.setHours(date.getHours(), date.getMinutes(), 0, 0);
        onChange(next);
      }} /> : null}
  </View>;
}

export function Publishing({ api, session, go }: ScreenProps) {
  const [page, setPage] = useState<Page>("calendar");
  const [account, setAccount] = useState("all");
  const [item, setItem] = useState<Publication | null>(null);
  const [batchId, setBatchId] = useState("");
  const [status, setStatus] = useState("all");
  const [display, setDisplay] = useState<"month" | "list">("month");
  const [month, setMonth] = useState(() => new Date());
  const [day, setDay] = useState<number | null>(null);
  const monthStart = new Date(month.getFullYear(), month.getMonth(), 1);
  const monthEnd = new Date(month.getFullYear(), month.getMonth() + 1, 1);
  const canManage = session.workspace.role !== "MEMBER";
  const accounts = useQuery<AccountsResponse>(api, accountsPath);
  const media = useQuery<MediaAsset[]>(api, page === "media" || page === "compose" || page === "batchForm" ? `${mediaPath}?status=READY` : null);
  const publications = useQuery<Publication[]>(api, page === "calendar" ? endpoint(publicationsPath, {
    instagramAccountId: account === "all" ? undefined : account,
    from: display === "month" ? monthStart.toISOString() : undefined,
    to: display === "month" ? new Date(monthEnd.getTime() - 1).toISOString() : undefined,
  }) : null, 30_000);
  const batches = useQuery<PublishingBatch[]>(api, page === "batches" ? endpoint(batchesPath, { instagramAccountId: account === "all" ? undefined : account }) : null, 30_000);
  const action = useAction();
  const filtered = publications.data?.filter(entry => status === "all" || status === entry.status);
  const visible = display === "month" ? filtered?.filter(entry => entry.scheduledFor &&
    publicationIsInMonth(entry.scheduledFor, month) && (day === null || new Date(entry.scheduledFor).getDate() === day)) : filtered;
  const accountList = accounts.data?.instagramAccounts ?? [];
  const readyMedia = media.data ?? [];
  const defaultAccount = accountList.find(entry => entry.id === account)?.id ?? accountList[0]?.id ?? "";
  const refresh = () => { accounts.refresh(); media.refresh(); publications.refresh(); batches.refresh(); };
  const cancelPublication = (id: string) => Alert.alert("Cancelar publicação?", "O servidor verifica se a publicação ainda pode ser cancelada.", [
    { text: "Manter", style: "cancel" },
    { text: "Cancelar publicação", style: "destructive", onPress: () => void action.run(async () => {
      await api(endpoint(publicationsPath, { id }), { method: "PATCH", body: { action: "cancel" } }); publications.refresh();
    }) },
  ]);

  if (page === "compose" && canManage) return <PublicationForm api={api} accounts={accountList} media={readyMedia} defaultAccount={defaultAccount}
    item={item} back={() => setPage("calendar")} />;
  if (page === "batchForm" && canManage) return <BatchForm api={api} accounts={accountList} media={readyMedia} defaultAccount={defaultAccount}
    back={() => setPage("batches")} />;
  if (page === "batchDetail") return <BatchDetails api={api} id={batchId} canManage={canManage} back={() => setPage("batches")} />;

  return <Screen title="Publicações" subtitle="Agenda, biblioteca e Speed Post." refresh={refresh}
    refreshing={accounts.loading || media.loading || publications.loading || batches.loading}>
    <Choices value={page} onChange={setPage} options={[
      { value: "calendar", label: "Agenda" }, { value: "media", label: "Biblioteca" }, { value: "batches", label: "Speed Post" },
    ]} />
    <QueryNotice {...accounts} retry={accounts.refresh} />
    {page !== "media" ? <AccountChoice value={account} onChange={setAccount} accounts={accountList} all /> : null}
    {accounts.data && accountList.length === 0 && canManage ? <Button label="Conectar Instagram" onPress={() => go("settings")} /> : null}
    {action.error ? <Body error>{action.error}</Body> : null}
    {page === "calendar" ? <>
      {canManage && accountList.length ? <Button label="Nova publicação" onPress={() => { setItem(null); setPage("compose"); }} /> : null}
      <Choices value={display} onChange={setDisplay} options={[
        { value: "month", label: "Calendário" }, { value: "list", label: "Lista e rascunhos" },
      ]} />
      {display === "month" ? <CalendarMonth month={month} selectedDay={day} publications={filtered ?? []}
        onMonth={value => { setMonth(value); setDay(null); }} onDay={setDay} /> : null}
      <Choices value={status} onChange={setStatus} options={[
        { value: "all", label: "Todas" }, { value: "DRAFT", label: "Rascunhos" }, { value: "SCHEDULED", label: "Agendadas" },
        { value: "FAILED", label: "Falhas" }, { value: "PUBLISHED", label: "Publicadas" },
      ]} />
      <QueryNotice {...publications} retry={publications.refresh} />
      {visible?.length === 0 ? <Body>Nenhuma publicação encontrada.</Body> : null}
      {visible?.map(entry => <Card key={entry.id}>
        <Label>{publicationStatus[entry.status] ?? entry.status}</Label><Body>{entry.caption || entry.assets?.[0]?.asset.filename || entry.type}</Body>
        <Body>{entry.instagramAccount ? `@${entry.instagramAccount.username} · ` : ""}{entry.scheduledFor ? new Date(entry.scheduledFor).toLocaleString("pt-BR") : "Sem data"}</Body>
        {entry.lastError ? <Body error>{entry.lastError}</Body> : null}
        {canManage && editStatuses.includes(entry.status) ? <View style={styles.choices}>
          <Button label="Editar" secondary onPress={() => { setItem(entry); setPage("compose"); }} />
          <Button label="Cancelar" secondary disabled={action.busy} onPress={() => cancelPublication(entry.id)} />
        </View> : null}
      </Card>)}
    </> : null}
    {page === "media" ? <>
      {canManage ? <MediaUpload api={api} refresh={media.refresh} /> : null}
      <QueryNotice {...media} retry={media.refresh} />
      {media.data?.length === 0 ? <Body>A biblioteca está vazia.</Body> : null}
      {readyMedia.map(asset => <Card key={asset.id}><Label>{asset.filename}</Label><Body>{asset.mediaType === "VIDEO" ? "Vídeo" : "Imagem"}</Body>
        {canManage ? <Button label="Excluir arquivo" secondary disabled={action.busy} onPress={() => Alert.alert("Excluir arquivo?", asset.filename, [
          { text: "Cancelar", style: "cancel" }, { text: "Excluir", style: "destructive", onPress: () => void action.run(async () => {
            await api(endpoint(mediaPath, { id: asset.id }), { method: "DELETE" }); media.refresh();
          }) },
        ])} /> : null}
      </Card>)}
    </> : null}
    {page === "batches" ? <>
      {canManage && accountList.length ? <Button label="Novo lote de Reels" onPress={() => setPage("batchForm")} /> : null}
      <QueryNotice {...batches} retry={batches.refresh} />
      {batches.data?.length === 0 ? <Body>Nenhum lote criado.</Body> : null}
      {batches.data?.map(batch => <Card key={batch.id}><Label>{batch.name}</Label>
        <Body>{publicationStatus[batch.status] ?? batch.status} · {batch.publishedItems}/{batch.totalItems} publicados · {batch.failedItems} falhas</Body>
        <Button label="Ver lote" secondary onPress={() => { setBatchId(batch.id); setPage("batchDetail"); }} />
      </Card>)}
    </> : null}
  </Screen>;
}

function CalendarMonth({ month, selectedDay, publications, onMonth, onDay }: {
  month: Date; selectedDay: number | null; publications: Publication[]; onMonth: (date: Date) => void; onDay: (day: number | null) => void;
}) {
  const title = new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric" }).format(month);
  const counts = new Map<number, number>();
  for (const item of publications) {
    if (!item.scheduledFor || !publicationIsInMonth(item.scheduledFor, month)) continue;
    const day = new Date(item.scheduledFor).getDate();
    counts.set(day, (counts.get(day) ?? 0) + 1);
  }
  const cells = monthDays(month);
  while (cells.length % 7) cells.push(null);
  return <Card><Label>{title}</Label>
    <View style={styles.choices}>
      <Button label="Mês anterior" secondary onPress={() => onMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))} />
      <Button label="Hoje" secondary onPress={() => onMonth(new Date())} />
      <Button label="Próximo mês" secondary onPress={() => onMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))} />
    </View>
    <View style={{ flexDirection: "row" }} accessible={false}>
      {["D", "S", "T", "Q", "Q", "S", "S"].map((value, index) =>
        <Text key={index} style={{ flex: 1, color: colors.muted, textAlign: "center", fontWeight: "700" }}>{value}</Text>)}
    </View>
    {Array.from({ length: cells.length / 7 }, (_, week) => <View key={week} style={{ flexDirection: "row" }}>
      {cells.slice(week * 7, week * 7 + 7).map((value, index) => {
        if (value === null) return <View key={index} style={{ flex: 1 }} />;
        const count = counts.get(value) ?? 0;
        const selected = value === selectedDay;
        return <Pressable key={index} accessibilityRole="button" accessibilityState={{ selected }}
          accessibilityLabel={`Dia ${value}, ${count} publicação(ões)`} onPress={() => onDay(selected ? null : value)}
          style={{ flex: 1, minHeight: 46, justifyContent: "center", alignItems: "center", borderRadius: 8,
            backgroundColor: selected ? colors.accent : "transparent" }}>
          <Text style={{ color: selected ? colors.bg : colors.text, fontWeight: count ? "800" : "400" }}>{value}</Text>
          {count ? <Text style={{ color: selected ? colors.bg : colors.accent, fontSize: 11 }}>{count}</Text> : null}
        </Pressable>;
      })}
    </View>)}
  </Card>;
}

function MediaUpload({ api, refresh }: { api: Api; refresh: () => void }) {
  const action = useAction();
  const [progress, setProgress] = useState("");
  const [failures, setFailures] = useState<string[]>([]);

  async function upload(files: MediaFile[]) {
    const errors: string[] = [];
    let done = 0;
    setFailures([]);
    for (const [index, file] of files.entries()) {
      const localFile = new File(file.uri);
      setProgress(`Enviando ${index + 1} de ${files.length}…`);
      try {
        const extension = file.name.split(".").at(-1)?.toLowerCase();
        const mimeType = extension === "jpg" || extension === "jpeg" ? "image/jpeg"
          : extension === "mp4" ? "video/mp4" : extension === "mov" ? "video/quicktime" : file.mimeType;
        const maximum = mimeType === "image/jpeg" ? 8 * 1024 * 1024 :
          mimeType === "video/mp4" || mimeType === "video/quicktime" ? 300 * 1024 * 1024 : 0;
        const byteSize = file.size || localFile.size;
        if (!maximum || !byteSize || byteSize > maximum) throw new Error("Use JPEG até 8 MB ou MP4/MOV até 300 MB.");
        const prepared = await api<{ asset: MediaAsset; signedUpload: { uploadUrl: string } }>(mediaPath,
          { method: "POST", body: { filename: file.name, mimeType, byteSize } });
        const signed = new URL(prepared.signedUpload.uploadUrl);
        if (signed.protocol !== "https:" || signed.username || signed.password) throw new Error("Endereço de upload inválido.");
        const abort = new AbortController();
        const timeout = setTimeout(() => abort.abort(), 300_000);
        try {
          const response = await uploadFetch(signed.href, { method: "PUT", headers: { "Content-Type": mimeType ?? "", "x-upsert": "false" },
            body: localFile, credentials: "omit", redirect: "error", signal: abort.signal });
          if (!response.ok) throw new Error("O armazenamento recusou o arquivo.");
        } catch {
          throw new Error("O upload não foi confirmado pelo armazenamento.");
        } finally { clearTimeout(timeout); }
        await api(mediaPath, { method: "PATCH", body: { id: prepared.asset.id, width: file.width || undefined, height: file.height || undefined,
          durationMs: file.durationMs ? Math.round(file.durationMs) : undefined } });
        done++;
      } catch (error) {
        errors.push(`${file.name} · ${errorMessage(error)}`);
      } finally {
        if (file.temporary) { try { localFile.delete(); } catch {} }
      }
    }
    setProgress(files.length ? `${done} de ${files.length} arquivos enviados.` : "");
    setFailures(errors);
    refresh();
  }

  return <Card><Label>Adicionar mídia</Label>
    <View style={styles.choices}>
      <Button label="Galeria" disabled={action.busy} onPress={() => void action.run(async () => {
        const selected = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images", "videos"], allowsMultipleSelection: true, selectionLimit: 20, quality: 1 });
        if (!selected.canceled) await upload(selected.assets.map(asset => ({
          uri: asset.uri, name: asset.fileName || decodeURIComponent(asset.uri.split("/").at(-1) ?? "Arquivo"),
          mimeType: asset.mimeType, size: asset.fileSize, width: asset.width, height: asset.height, durationMs: asset.duration ?? undefined,
        })));
      })} />
      <Button label="Arquivos" secondary disabled={action.busy} onPress={() => void action.run(async () => {
        const selected = await DocumentPicker.getDocumentAsync({ type: ["image/jpeg", "video/mp4", "video/quicktime"], multiple: true, copyToCacheDirectory: true });
        if (!selected.canceled) await upload(selected.assets.map(asset => ({ ...asset, temporary: true })));
      })} />
    </View>
    {progress ? <Body>{progress}</Body> : null}
    {action.error ? <Body error>{action.error}</Body> : null}
    {failures.map((error, index) => <Body key={index} error>{error}</Body>)}
  </Card>;
}

function AssetChoice({ media, chosen, onChange, maximum }: { media: MediaAsset[]; chosen: string[]; onChange: (ids: string[]) => void; maximum: number }) {
  const [filter, setFilter] = useState("");
  const matching = media.filter(asset => asset.filename.toLowerCase().includes(filter.toLowerCase()));
  function move(index: number, delta: number) {
    const ids = [...chosen];
    [ids[index], ids[index + delta]] = [ids[index + delta], ids[index]];
    onChange(ids);
  }
  return <Card><Label>Mídia ({chosen.length}/{maximum})</Label>
    {chosen.length > 1 ? chosen.map((id, index) => <View key={id} style={styles.field}>
      <Body>{index + 1}. {media.find(asset => asset.id === id)?.filename ?? "Arquivo selecionado"}</Body>
      <View style={styles.choices}>
        {index > 0 ? <Button label="Mover para cima" secondary onPress={() => move(index, -1)} /> : null}
        {index + 1 < chosen.length ? <Button label="Mover para baixo" secondary onPress={() => move(index, 1)} /> : null}
      </View>
    </View>) : null}
    {media.length ? <Field label="Buscar arquivo" value={filter} onChangeText={setFilter} /> : <Body>Adicione arquivos na Biblioteca.</Body>}
    {matching.map(asset => <Toggle key={asset.id} label={asset.filename} value={chosen.includes(asset.id)}
      disabled={maximum > 1 && chosen.length >= maximum && !chosen.includes(asset.id)}
      onChange={selected => onChange(selected ? maximum === 1 ? [asset.id] : [...chosen, asset.id] : chosen.filter(id => id !== asset.id))} />)}
  </Card>;
}

function PublicationForm({ api, accounts, defaultAccount, media, item, back }: {
  api: Api; accounts: Account[]; defaultAccount: string; media: MediaAsset[]; item: Publication | null; back: () => void;
}) {
  const [account, setAccount] = useState(item?.instagramAccountId ?? defaultAccount);
  const [type, setType] = useState<Publication["type"]>(item?.type ?? "REEL");
  const [trial, setTrial] = useState(item?.reelMode === "TRIAL");
  const [caption, setCaption] = useState(item?.caption ?? "");
  const [collaborators, setCollaborators] = useState(item?.collaborators?.join(", ") ?? "");
  const [chosen, setChosen] = useState(item?.assets?.map(entry => entry.asset.id) ?? []);
  const [date, setDate] = useState(item?.scheduledFor ? new Date(item.scheduledFor) : minutesAhead(60));
  const [mode, setMode] = useState(item?.scheduledFor ? "scheduled" : "draft");
  const [confirmed, setConfirmed] = useState(false);
  const action = useAction();
  const available = media.filter(asset => type === "CAROUSEL" || asset.mediaType === (type === "REEL" ? "VIDEO" : "IMAGE"));
  const locked = Boolean(item?.metaContainerId);
  const canInvite = Boolean(accounts.find(entry => entry.id === account)?.canInviteReelCollaborators);
  function save() {
    void action.run(async () => {
      if (!locked && (!account || !chosen.length || (type === "CAROUSEL" && chosen.length < 2))) throw new Error("Escolha a conta e as mídias da publicação.");
      if (mode === "scheduled" && date.getTime() <= Date.now()) throw new Error("Escolha uma data futura.");
      const content = {
        instagramAccountId: account, type, reelMode: type === "REEL" && trial ? "TRIAL" : "STANDARD", caption, assetIds: chosen, timezone: timeZone,
        collaborators: type === "REEL" && canInvite ? collaborators.trim().split(/[,\s]+/).filter(Boolean) : [],
      };
      const scheduledFor = mode === "scheduled" ? date.toISOString() : null;
      await api(endpoint(publicationsPath, { id: item?.id }), {
        method: item ? "PATCH" : "POST",
        body: item ? { ...(locked ? {} : content), scheduledFor, action: mode === "now" ? "publish" : mode === "scheduled" ? "reschedule" : undefined }
          : { ...content, scheduledFor, publishNow: mode === "now" },
      });
      setConfirmed(true);
      back();
    });
  }
  return <Screen title={item ? "Editar publicação" : "Nova publicação"}>
    <Button label="‹ Agenda" secondary disabled={action.busy} onPress={back} />
    {locked ? <Body>Esta publicação já tem um contêiner do Instagram. Você pode reagendar ou tentar publicar novamente.</Body> : <>
      <AccountChoice value={account} onChange={setAccount} accounts={accounts} />
      <Choices value={type} onChange={value => { if (type !== value) { setType(value); setChosen([]); } }} options={[
        { value: "REEL", label: "Reel" }, { value: "IMAGE_POST", label: "Imagem" }, { value: "CAROUSEL", label: "Carrossel" },
      ]} />
      {type === "REEL" ? <Toggle label="Reel de teste" value={trial} onChange={setTrial} /> : null}
      {type === "REEL" && canInvite ? <Field label="Colaboradores do Reel" placeholder="@perfil1, @perfil2"
        autoCapitalize="none" autoCorrect={false} value={collaborators} onChangeText={setCollaborators} /> : null}
      <Field label="Legenda" value={caption} onChangeText={setCaption} multiline maxLength={2200} />
      <AssetChoice media={available} chosen={chosen} onChange={setChosen} maximum={type === "CAROUSEL" ? 10 : 1} />
    </>}
    <Choices value={mode} onChange={setMode} options={[
      { value: "draft", label: "Rascunho" }, { value: "scheduled", label: "Agendar" }, { value: "now", label: "Publicar agora" },
    ]} />
    {mode === "scheduled" ? <DateField label="Data de publicação" value={date} onChange={setDate} /> : null}
    {action.error ? <Body error>{action.error}</Body> : null}
    <Button label={mode === "now" ? "Enviar para publicação" : "Salvar publicação"} disabled={action.busy || confirmed}
      onPress={mode === "now" ? () => Alert.alert("Publicar agora?", "A publicação será enviada para a fila do Instagram.",
        [{ text: "Cancelar", style: "cancel" }, { text: "Publicar", onPress: save }]) : save} />
  </Screen>;
}

function localDate(date: Date) {
  const pad = (number: number) => String(number).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function BatchForm({ api, accounts, defaultAccount, media, back }: {
  api: Api; accounts: Account[]; defaultAccount: string; media: MediaAsset[]; back: () => void;
}) {
  const [account, setAccount] = useState(defaultAccount);
  const [name, setName] = useState("");
  const [caption, setCaption] = useState("");
  const [collaborators, setCollaborators] = useState("");
  const [trial, setTrial] = useState(false);
  const [chosen, setChosen] = useState<string[]>([]);
  const [captions, setCaptions] = useState<Record<string, string>>({});
  const [customDates, setCustomDates] = useState<Record<string, Date>>({});
  const [start, setStart] = useState(() => minutesAhead(24 * 60));
  const [order, setOrder] = useState("MANUAL");
  const [custom, setCustom] = useState(false);
  const [slots, setSlots] = useState("09:00");
  const canInvite = Boolean(accounts.find(entry => entry.id === account)?.canInviteReelCollaborators);
  const action = useAction();

  async function save() {
    await action.run(async () => {
      if (!account || !name.trim() || !chosen.length) throw new Error("Informe nome, conta e pelo menos um vídeo.");
      const timeSlots = slots.split(/[,;\n]/).map(entry => entry.trim()).filter(Boolean);
      if (!custom && (!timeSlots.length || timeSlots.length > 25 || new Set(timeSlots).size !== timeSlots.length ||
        timeSlots.some(slot => !/^([01]\d|2[0-3]):[0-5]\d$/.test(slot)))) throw new Error("Informe até 25 horários distintos no formato HH:MM.");
      const items = chosen.map(assetId => ({ assetId, caption: captions[assetId]?.trim() || undefined,
        scheduledFor: custom ? customDates[assetId]?.toISOString() : undefined }));
      if (custom && items.some(entry => !entry.scheduledFor || Date.parse(entry.scheduledFor) <= Date.now())) {
        throw new Error("Selecione uma data futura para cada vídeo.");
      }
      await api(batchesPath, { method: "POST", body: { name: name.trim(), instagramAccountId: account, items, orderMode: order,
        postsPerDay: custom ? 1 : timeSlots.length, scheduleMode: custom ? "CUSTOM" : "FIXED", timezone: timeZone,
        timeSlots: custom ? [] : timeSlots, startsOn: localDate(start), defaultCaption: caption, reelMode: trial ? "TRIAL" : "STANDARD",
        collaborators: canInvite ? collaborators.trim().split(/[,\s]+/).filter(Boolean) : [] } });
      back();
    });
  }

  return <Screen title="Novo lote" subtitle="Organize os Reels e escolha quando serão publicados.">
    <Button label="‹ Speed Post" secondary disabled={action.busy} onPress={back} />
    <AccountChoice value={account} onChange={setAccount} accounts={accounts} />
    <Field label="Nome do lote" value={name} onChangeText={setName} maxLength={100} />
    <Field label="Legenda padrão" multiline value={caption} onChangeText={setCaption} maxLength={2200} />
    <Toggle label="Reels de teste" value={trial} onChange={setTrial} />
    {canInvite ? <Field label="Colaboradores de todos os Reels" placeholder="@perfil1, @perfil2"
      autoCapitalize="none" autoCorrect={false} value={collaborators} onChangeText={setCollaborators} /> : null}
    <AssetChoice media={media.filter(asset => asset.mediaType === "VIDEO")} chosen={chosen} onChange={setChosen} maximum={100} />
    <Label>Ordem de publicação</Label>
    <Choices value={order} onChange={setOrder} options={[
      { value: "MANUAL", label: "Manual" }, { value: "SEQUENTIAL", label: "Sequencial" }, { value: "RANDOM", label: "Aleatória" },
    ]} />
    <Toggle label="Horário individual por vídeo" value={custom} onChange={setCustom} />
    {!custom ? <Card>
      <DateField label="Dia de início" value={start} onChange={setStart} />
      <Field label="Horários diários separados por vírgula" value={slots} onChangeText={setSlots} autoCapitalize="none" />
    </Card> : null}
    {chosen.map(id => <Card key={id}><Label>{media.find(asset => asset.id === id)?.filename ?? "Vídeo"}</Label>
      <Field label="Legenda do vídeo" value={captions[id] ?? ""} onChangeText={value => setCaptions(previous => ({ ...previous, [id]: value }))} multiline maxLength={2200} />
      {custom ? <>
        {customDates[id] ? <DateField label="Data de publicação" value={customDates[id]} onChange={value => setCustomDates(previous => ({ ...previous, [id]: value }))} />
          : <Button label="Adicionar horário" secondary onPress={() => setCustomDates(previous => ({ ...previous, [id]: minutesAhead(60) }))} />}
      </> : null}
    </Card>)}
    {action.error ? <Body error>{action.error}</Body> : null}
    <Button label="Agendar lote" disabled={action.busy} onPress={() => Alert.alert("Agendar este lote?", `${chosen.length} vídeo(s).`, [
      { text: "Cancelar", style: "cancel" }, { text: "Agendar", onPress: () => void save() },
    ])} />
  </Screen>;
}

function BatchDetails({ api, id, canManage, back }: { api: Api; id: string; canManage: boolean; back: () => void }) {
  const path = `${batchesPath}/${encodeURIComponent(id)}`;
  const query = useQuery<PublishingBatch & { publications: Publication[] }>(api, path, 20_000);
  const action = useAction();
  const batch = query.data;
  const change = (next: "cancel" | "pause" | "resume") => void action.run(async () => {
    await api(path, { method: "PATCH", body: { action: next } }); query.refresh();
  });
  return <Screen title={batch?.name ?? "Lote de Reels"} refresh={query.refresh} refreshing={query.loading}>
    <Button label="‹ Speed Post" secondary onPress={back} />
    <QueryNotice {...query} retry={query.refresh} />
    {batch ? <>
      <Card><Label>{publicationStatus[batch.status] ?? batch.status}</Label><Body>{batch.publishedItems}/{batch.totalItems} publicados · {batch.failedItems} falhas</Body></Card>
      {canManage ? <View style={styles.choices}>
        {["SCHEDULED", "RUNNING"].includes(batch.status) ? <Button label="Pausar" secondary disabled={action.busy} onPress={() => change("pause")} /> : null}
        {["PAUSED", "FAILED"].includes(batch.status) ? <Button label="Retomar" disabled={action.busy} onPress={() => change("resume")} /> : null}
        {["DRAFT", "SCHEDULED", "RUNNING", "PAUSED", "FAILED"].includes(batch.status)
          ? <Button label="Cancelar lote" secondary disabled={action.busy} onPress={() => Alert.alert("Cancelar lote?", batch.name,
            [{ text: "Manter", style: "cancel" }, { text: "Cancelar lote", style: "destructive", onPress: () => change("cancel") }])} /> : null}
      </View> : null}
      {batch.publications.map(entry => <Card key={entry.id}>
        <Label>{entry.assets?.[0]?.asset.filename || "Reel"}</Label>
        <Body>{publicationStatus[entry.status] ?? entry.status}{entry.scheduledFor ? ` · ${new Date(entry.scheduledFor).toLocaleString("pt-BR")}` : ""}</Body>
        {entry.lastError ? <Body error>{entry.lastError}</Body> : null}
      </Card>)}
    </> : null}
    {action.error ? <Body error>{action.error}</Body> : null}
  </Screen>;
}
