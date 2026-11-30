import { useState } from "react";
import { Linking, StyleSheet, Text, View } from "react-native";
import { accountsPath, endpoint, type Account, type AccountsResponse } from "./api";
import type { ScreenProps } from "./App";
import { Body, Button, Card, Choices, colors, Label, QueryNotice, Screen, useQuery } from "./ui";

type Log = { id: string; status: string; matchedKeyword?: string; commenterUsername?: string | null; createdAt: string;
  commentText?: string | null; errorMessage?: string | null; automation?: { name: string }; instagramAccount?: { username: string } };
type Stats = {
  userName: string | null; instagramAccounts: Account[]; contactsCount: number; totalAutomations: number;
  activeAutomations: number; dmsSentToday: number; dmsSentWeek: number; dmsSentMonth: number; dmsFailedMonth: number;
  dmsSkippedMonth: number; totalDMs: number; clicksThisMonth: number; totalClicks: number; ctrThisMonth: number;
  dailyDMs: { date: string; count: number }[]; topKeywords: { keyword: string; count: number }[]; recentLogs: Log[];
};

export function AccountChoice({ value, onChange, accounts, all = false }: {
  value: string; onChange: (value: string) => void; accounts: Account[]; all?: boolean;
}) {
  return <Choices value={value} onChange={onChange} options={[
    ...(all ? [{ value: "all", label: "Todas" }] : []),
    ...accounts.map(account => ({ value: account.id, label: `@${account.username}` })),
  ]} />;
}

function Metric({ label, value }: { label: string; value: number | string }) {
  return <View style={dash.metric}><Text style={dash.metricValue}>{typeof value === "number" ? value.toLocaleString("pt-BR") : value}</Text><Body>{label}</Body></View>;
}

function LogCard({ item }: { item: Log }) {
  return <Card><Label>{item.automation?.name ?? "Envio"}</Label>
    <Body>{item.status} · {new Date(item.createdAt).toLocaleString("pt-BR")}</Body>
    {item.instagramAccount?.username ? <Body>@{item.instagramAccount.username}</Body> : null}
    {item.matchedKeyword ? <Body>Palavra-chave · {item.matchedKeyword}</Body> : null}
    {item.commentText ? <Body>{item.commentText}</Body> : null}
    {item.errorMessage ? <Body error>{item.errorMessage}</Body> : null}
  </Card>;
}

export function Dashboard({ api, session, go }: ScreenProps) {
  const [account, setAccount] = useState("all");
  const query = useQuery<Stats>(api, endpoint("/api/dashboard/stats", { instagramAccountId: account }), 60_000);
  const stats = query.data;
  const accounts = useQuery<AccountsResponse>(api, accountsPath);
  const days = stats?.dailyDMs?.slice(-14) ?? [];
  const max = Math.max(1, ...days.map(day => day.count));
  return <Screen title={stats?.userName ? `Olá, ${stats.userName}` : "Painel"} subtitle={session.workspace.name}
    refresh={() => { query.refresh(); accounts.refresh(); }} refreshing={query.loading || accounts.loading}>
    <AccountChoice accounts={accounts.data?.instagramAccounts ?? []} value={account} onChange={setAccount} all />
    <QueryNotice {...query} retry={query.refresh} />
    {stats ? <>
      <View style={dash.metrics}>
        <Metric label="Mensagens hoje" value={stats.dmsSentToday} /><Metric label="Mensagens na semana" value={stats.dmsSentWeek} />
        <Metric label="Mensagens no mês" value={stats.dmsSentMonth} /><Metric label="Campanhas ativas" value={stats.activeAutomations} />
        <Metric label="Contatos" value={stats.contactsCount} /><Metric label="Cliques no mês" value={stats.clicksThisMonth} />
        <Metric label="Taxa de cliques" value={`${stats.ctrThisMonth.toLocaleString("pt-BR")}%`} />
        <Metric label="Falhas no mês" value={stats.dmsFailedMonth} />
      </View>
      {days.length ? <Card><Label>Envios por dia</Label>
        <View style={dash.chart} accessible accessibilityLabel={days.map(day => `${day.date}, ${day.count}`).join(". ")}>
          {days.map(day => <View key={day.date} style={[dash.bar, { height: Math.max(2, 72 * day.count / max) }]} />)}
        </View>
        <Body>{days[0]?.date} – {days.at(-1)?.date}</Body>
      </Card> : null}
      {!stats.instagramAccounts.length ? <Button label="Conectar Instagram" onPress={() => go("settings")} /> : null}
      <Button label="Visão geral do Instagram" secondary onPress={() => go("overview")} />
      <Button label="Histórico de envios" secondary onPress={() => go("logs")} />
      {stats.topKeywords.length ? <Card><Label>Palavras mais acionadas</Label>
        {stats.topKeywords.map(keyword => <Body key={keyword.keyword}>{keyword.keyword} · {keyword.count}</Body>)}
      </Card> : null}
      {stats.recentLogs.length ? <Label>Atividade recente</Label> : null}
      {stats.recentLogs.map(item => <LogCard key={item.id} item={item} />)}
    </> : null}
  </Screen>;
}

type OverviewData = {
  followers: number | null; insightsAvailable: boolean; truncated: boolean; limitations?: string[];
  followerHistory: { date: string; followers: number }[];
  totals: { posts: number; views: number; reach: number; likes: number; comments: number; saved: number; shares: number; interactions: number };
  posts: { id: string; caption: string | null; permalink: string | null; mediaType: string; timestamp: string;
    views: number | null; reach: number | null; likes: number; comments: number; saved: number | null; shares: number | null }[];
};

export function Overview({ api, go }: ScreenProps) {
  const accounts = useQuery<AccountsResponse>(api, accountsPath);
  const [selected, setSelected] = useState("");
  const [count, setCount] = useState("10");
  const id = selected || accounts.data?.selectedInstagramAccountId || "";
  const query = useQuery<OverviewData>(api, id ? endpoint("/api/instagram/overview", { instagramAccountId: id, count }) : null);
  const data = query.data;
  return <Screen title="Visão geral" subtitle="Métricas das publicações do Instagram." refresh={query.refresh} refreshing={query.loading}>
    <QueryNotice {...accounts} retry={accounts.refresh} />
    <AccountChoice value={id} onChange={setSelected} accounts={accounts.data?.instagramAccounts ?? []} />
    {accounts.data && !id ? <Button label="Conectar Instagram" onPress={() => go("settings")} /> : null}
    {id ? <Choices value={count} onChange={setCount} options={["10", "25", "50", "all"].map(value => ({ value, label: value === "all" ? "Todas" : value }))} /> : null}
    <QueryNotice {...query} retry={query.refresh} />
    {data ? <>
      <View style={dash.metrics}>
        <Metric label="Seguidores" value={data.followers ?? "—"} /><Metric label="Publicações" value={data.totals.posts} />
        <Metric label="Visualizações" value={data.insightsAvailable ? data.totals.views : "—"} />
        <Metric label="Alcance" value={data.insightsAvailable ? data.totals.reach : "—"} />
        <Metric label="Interações" value={data.totals.interactions} /><Metric label="Comentários" value={data.totals.comments} />
        <Metric label="Curtidas" value={data.totals.likes} /><Metric label="Compartilhamentos" value={data.insightsAvailable ? data.totals.shares : "—"} />
      </View>
      {data.truncated ? <Body>O provedor limitou a quantidade de publicações retornadas.</Body> : null}
      {data.limitations?.map(note => <Body key={note}>{note}</Body>)}
      {data.followerHistory.length ? <Card><Label>Histórico de seguidores</Label>
        {data.followerHistory.slice(-7).map(day => <Body key={day.date}>{day.date} · {day.followers}</Body>)}
      </Card> : null}
      {data.posts.map(post => <Card key={post.id}><Label>{post.mediaType}</Label>
        <Body>{post.caption || new Date(post.timestamp).toLocaleDateString("pt-BR")}</Body>
        <Body>{post.likes} curtidas · {post.comments} comentários · {post.views ?? "—"} visualizações</Body>
        {post.permalink?.startsWith("https://") ? <Button label="Abrir no Instagram" secondary onPress={() => { if (post.permalink) void Linking.openURL(post.permalink).catch(() => {}); }} /> : null}
      </Card>)}
    </> : null}
  </Screen>;
}

export function Activity({ api }: ScreenProps) {
  const [account, setAccount] = useState("all");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const accounts = useQuery<AccountsResponse>(api, accountsPath);
  const query = useQuery<{ logs: Log[]; pagination: { totalPages: number } }>(api,
    endpoint("/api/logs", { page: String(page), status, instagramAccountId: account }));
  return <Screen title="Histórico de envios" refresh={query.refresh} refreshing={query.loading}>
    <AccountChoice accounts={accounts.data?.instagramAccounts ?? []} value={account} onChange={value => { setAccount(value); setPage(1); }} all />
    <Choices value={status} onChange={value => { setStatus(value); setPage(1); }} options={[
      { value: "", label: "Todos" }, { value: "SENT", label: "Enviados" },
      { value: "FAILED", label: "Falhas" }, { value: "SKIPPED_DEDUP", label: "Duplicados" },
      { value: "SKIPPED_RATE_LIMIT", label: "Limite de envios" }, { value: "SKIPPED_PLAN_LIMIT", label: "Limite do plano" },
      { value: "SKIPPED_NO_MATCH", label: "Sem correspondência" },
    ]} />
    <QueryNotice {...query} retry={query.refresh} />
    {query.data?.logs.map(item => <LogCard key={item.id} item={item} />)}
    {query.data?.logs.length === 0 ? <Body>Nenhum envio encontrado.</Body> : null}
    {page > 1 ? <Button label="Página anterior" secondary onPress={() => setPage(page - 1)} /> : null}
    {query.data && page < query.data.pagination.totalPages ? <Button label="Próxima página" secondary onPress={() => setPage(page + 1)} /> : null}
  </Screen>;
}

const dash = StyleSheet.create({
  metrics: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  metric: { flexGrow: 1, flexBasis: "46%", borderRadius: 12, padding: 12, gap: 3, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.panel },
  metricValue: { color: colors.accent, fontSize: 25, fontWeight: "800" },
  chart: { flexDirection: "row", alignItems: "flex-end", height: 76, gap: 4 },
  bar: { backgroundColor: colors.accent, borderRadius: 3, flex: 1, minWidth: 3 },
});
