import { useRef, useState } from "react";
import { Alert, Share, View } from "react-native";
import * as Crypto from "expo-crypto";
import { Directory, File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import type { BillingStatus, BillingUsage } from "@/lib/billing/browser-contract";
import { apiOrigin, accountsPath, endpoint, type AccountsResponse, type Api, type Workspace } from "./api";
import type { ScreenProps } from "./App";
import { openHttps, openPublic } from "./links";
import { Body, Button, Card, Choices, Field, Label, QueryNotice, Screen, styles, useAction, useQuery } from "./ui";

type SettingsPage = "main" | "team" | "billing" | "privacy" | "diagnostics" | "zernio";
type SettingsProps = ScreenProps & { onSignOut: () => void; signOutError: string | null; signOutBusy: boolean };
type Role = "ADMIN" | "MEMBER";

function confirm(title: string, message: string, label: string, action: () => void) {
  Alert.alert(title, message, [{ text: "Cancelar", style: "cancel" }, { text: label, style: "destructive", onPress: action }]);
}

export function Settings(props: SettingsProps) {
  const { api, session, refreshSession, onSignOut, signOutError, signOutBusy } = props;
  const [page, setPage] = useState<SettingsPage>("main");
  const [deletionRequested, setDeletionRequested] = useState(false);
  const accounts = useQuery<AccountsResponse>(api, page === "main" ? accountsPath : null);
  const workspaces = useQuery<{ workspaces: Workspace[] }>(api, page === "main" && session.billingEnabled ? "/api/workspace/selection" : null);
  const action = useAction();
  const manage = session.workspace.role !== "MEMBER";
  const back = () => setPage("main");
  if (page === "team") return <Team {...props} back={back} />;
  if (page === "billing") return <Billing {...props} back={back} />;
  if (page === "privacy") return <ContactData api={api} back={back} />;
  if (page === "diagnostics") return <Diagnostics {...props} back={back} />;
  if (page === "zernio") return <Zernio api={api} back={back} />;

  return <Screen title="Ajustes" refresh={() => { refreshSession(); accounts.refresh(); workspaces.refresh(); }} refreshing={accounts.loading || workspaces.loading}>
    <Card><Label>{session.user.name || session.user.email || "Minha conta"}</Label>
      {session.user.name && session.user.email ? <Body>{session.user.email}</Body> : null}
      <Body>{session.workspace.name} · {roleName(session.workspace.role)}</Body>
      {workspaces.data && workspaces.data.workspaces.length > 1 ? workspaces.data.workspaces.map(workspace =>
        <Button key={workspace.id} label={workspace.name} secondary={workspace.id !== session.workspace.id} disabled={action.busy || workspace.id === session.workspace.id}
          onPress={() => void action.run(async () => {
            await api("/api/workspace/selection", { method: "POST", unscoped: true, body: { workspaceId: workspace.id } });
            refreshSession();
          })} />) : null}
      {workspaces.error ? <Body error>{workspaces.error}</Body> : null}
    </Card>
    <Card><Label>Instagram profissional</Label>
      <QueryNotice {...accounts} retry={accounts.refresh} />
      {accounts.data?.instagramAccounts.length === 0 ? <Body>Nenhuma conta conectada.</Body> : null}
      {accounts.data?.instagramAccounts.map(account => <Card key={account.id}><Label>@{account.username}</Label>
        {manage ? <Button label="Desconectar" secondary disabled={action.busy} onPress={() => confirm("Desconectar conta?",
          "Isso interrompe as automações desta conta e remove seus registros vinculados.", "Desconectar", () => void action.run(async () => {
            await api("/api/instagram/disconnect", { method: "POST", body: { instagramAccountId: account.id } }); accounts.refresh();
          }))} /> : null}
      </Card>)}
      {manage ? <>
        <Button label="Conectar ou reconectar Instagram" onPress={() => openPublic("/settings")} />
        <Body>A conexão oficial da Meta é concluída no navegador. Ao voltar, a lista de contas é atualizada.</Body>
        <Button label="Integrações avançadas" secondary onPress={() => setPage("zernio")} />
      </> : null}
    </Card>
    <Button label="Equipe e convites" secondary onPress={() => setPage("team")} />
    {session.billingEnabled ? <Button label="Assinatura e uso" secondary onPress={() => setPage("billing")} /> : null}
    {manage ? <>
      <Button label="Dados de contatos" secondary onPress={() => setPage("privacy")} />
      <Button label="Diagnósticos" secondary onPress={() => setPage("diagnostics")} />
    </> : null}
    <Button label="Política de privacidade" secondary onPress={() => openPublic("/privacy")} />
    <Button label="Termos de uso" secondary onPress={() => openPublic("/terms")} />
    <Button label="Suporte" secondary onPress={() => openPublic("/support")} />
    <Button label="Informações sobre exclusão de dados" secondary onPress={() => openPublic("/data-deletion")} />
    <Button label="Solicitar exclusão da conta" secondary disabled={action.busy || deletionRequested} onPress={() =>
      confirm("Solicitar exclusão da sua conta?", "A equipe de privacidade receberá uma solicitação vinculada ao seu e-mail e entrará em contato para concluir o processo.",
        "Solicitar exclusão", () => void action.run(async () => {
          await api("/api/mobile/account-deletion", { method: "POST", unscoped: true });
          setDeletionRequested(true);
        }))} />
    {deletionRequested ? <Body>Solicitação recebida. Acompanhe os próximos passos pelo seu e-mail cadastrado.</Body> : null}
    {action.error || signOutError ? <Body error>{action.error || signOutError}</Body> : null}
    <Button label="Sair da conta" secondary disabled={signOutBusy} onPress={onSignOut} />
  </Screen>;
}

function roleName(role: Workspace["role"]) {
  return { OWNER: "Proprietário", ADMIN: "Administrador", MEMBER: "Membro" }[role];
}

type TeamData = {
  members: { id: string; role: Workspace["role"]; user: { id: string; name: string | null; email: string | null } }[];
  invitations: { id: string; role: Role; email: string; inviteUrl: string; expiresAt: string }[];
};
function Team({ api, session, refreshSession, back }: ScreenProps & { back: () => void }) {
  const path = "/api/workspace/members";
  const query = useQuery<TeamData>(api, path);
  const action = useAction();
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Role>("MEMBER");
  const [inviteLink, setInviteLink] = useState("");
  const [inviteNotice, setInviteNotice] = useState("");
  const manage = session.workspace.role !== "MEMBER";
  const mutate = (method: "PATCH" | "DELETE", body: object) => void action.run(async () => {
    await api(path, { method, body }); query.refresh();
  });
  return <Screen title="Equipe e convites" refresh={query.refresh} refreshing={query.loading}>
    <Button label="‹ Ajustes" secondary onPress={back} />
    <QueryNotice {...query} retry={query.refresh} />
    {manage ? <Card><Label>Convidar pessoa</Label>
      <Field label="E-mail do convite" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" />
      <Choices value={role} onChange={setRole} options={[{ value: "MEMBER", label: "Membro" }, { value: "ADMIN", label: "Administrador" }]} />
      <Button label="Criar convite" disabled={action.busy || !email.includes("@")} onPress={() => void action.run(async () => {
        await api(path, { method: "POST", body: { email: email.trim(), role } }); setEmail(""); query.refresh();
      })} />
    </Card> : null}
    <Card><Label>Aceitar convite recebido</Label>
      <Field label="Link do convite" value={inviteLink} onChangeText={setInviteLink} keyboardType="url" autoCapitalize="none" autoCorrect={false} />
      <Button label="Aceitar convite" secondary disabled={action.busy || !inviteLink.trim()} onPress={() => void action.run(async () => {
        let url: URL | undefined;
        try { url = new URL(inviteLink.trim()); } catch { /* Invalid links are handled below. */ }
        const token = url?.origin === apiOrigin ? /^\/invite\/([A-Za-z0-9_-]{16,128})\/?$/.exec(url.pathname)?.[1] : undefined;
        if (!token) throw new Error("Informe um link de convite do Ping Chat.");
        const accepted = await api<{ workspaceName: string }>("/api/workspace/invitations/accept",
          { method: "POST", unscoped: true, body: { token } });
        setInviteLink(""); setInviteNotice(`Convite aceito · ${accepted.workspaceName}`);
        refreshSession(); query.refresh();
      })} />
      {inviteNotice ? <Body>{inviteNotice}</Body> : null}
    </Card>
    {action.error ? <Body error>{action.error}</Body> : null}
    {query.data?.members.map(member => <Card key={member.id}>
      <Label>{member.user.name || member.user.email || "Membro"}</Label><Body>{roleName(member.role)}</Body>
      {manage && member.role !== "OWNER" && member.user.id !== session.user.id ? <View style={styles.choices}>
        <Button label={member.role === "MEMBER" ? "Tornar administrador" : "Tornar membro"} secondary disabled={action.busy}
          onPress={() => mutate("PATCH", { memberId: member.id, role: member.role === "MEMBER" ? "ADMIN" : "MEMBER" })} />
        <Button label="Remover" secondary disabled={action.busy} onPress={() => confirm("Remover membro?", member.user.email ?? "", "Remover",
          () => mutate("DELETE", { memberId: member.id }))} />
      </View> : null}
    </Card>)}
    {query.data?.invitations.map(invite => <Card key={invite.id}><Label>{invite.email}</Label>
      <Body>{roleName(invite.role)} · vence em {new Date(invite.expiresAt).toLocaleDateString("pt-BR")}</Body>
      <View style={styles.choices}>
        <Button label="Compartilhar convite" secondary onPress={() => void action.run(async () => { await Share.share({ message: invite.inviteUrl }); })} />
        <Button label="Revogar" secondary disabled={action.busy} onPress={() => confirm("Revogar convite?", invite.email, "Revogar",
          () => mutate("DELETE", { invitationId: invite.id }))} />
      </View>
    </Card>)}
  </Screen>;
}

function Billing({ api, session, back }: ScreenProps & { back: () => void }) {
  const status = useQuery<BillingStatus>(api, "/api/billing/status", 30_000);
  const usage = useQuery<BillingUsage>(api, "/api/billing/usage", 30_000);
  const action = useAction();
  const cancellation = useRef<string | null>(null);
  const [notice, setNotice] = useState("");
  const data = status.data;
  const labels: Record<string, string> = { NOT_STARTED: "Sem período de teste", TRIALING: "Período de teste", ACTIVE: "Ativa",
    EXPIRED: "Expirada", CANCELED: "Cancelada", PAST_DUE: "Pagamento pendente", SUSPENDED: "Suspensa", REVIEW_REQUIRED: "Em revisão", LIFETIME: "Acesso vitalício" };

  return <Screen title="Assinatura e uso" refresh={() => { status.refresh(); usage.refresh(); }} refreshing={status.loading || usage.loading}>
    <Button label="‹ Ajustes" secondary onPress={back} />
    <QueryNotice {...status} retry={status.refresh} />
    {data ? <Card>
      <Label>{labels[data.status ?? ""] ?? "Assinatura"}</Label>
      {data.planId ? <Body>Plano · {data.planId}</Body> : null}
      {data.paidThrough ? <Body>Acesso até {new Date(data.paidThrough).toLocaleDateString("pt-BR")}</Body> : null}
      {data.trialEndsAt ? <Body>Teste até {new Date(data.trialEndsAt).toLocaleDateString("pt-BR")}</Body> : null}
      {data.cancellationPending ? <Body>Cancelamento em processamento.</Body> : null}
      {data.status === "NOT_STARTED" && session.workspace.role === "OWNER" ?
        <Button label="Iniciar teste gratuito de três dias" disabled={action.busy} onPress={() => void action.run(async () => {
          await api("/api/billing/trial", { method: "POST" });
          setNotice("Período de teste iniciado."); status.refresh(); usage.refresh();
        })} /> : null}
      {data.canCancelRenewal && !data.cancellationPending && session.workspace.role === "OWNER" ?
        <Button label="Cancelar renovação" secondary disabled={action.busy} onPress={() => confirm("Cancelar a próxima renovação?",
          "Seu acesso segue o período já contratado.", "Cancelar renovação", () => void action.run(async () => {
            cancellation.current ??= Crypto.randomUUID();
            await api("/api/billing/cancel", { method: "POST", body: { requestId: cancellation.current } });
            setNotice("Solicitação de cancelamento recebida."); status.refresh(); usage.refresh();
          }))} /> : null}
    </Card> : null}
    <QueryNotice {...usage} retry={usage.refresh} />
    {usage.data?.hasAccess ? <Card><Label>Limites do espaço de trabalho</Label>
      <Body>{usage.data.limits.accounts} contas · {usage.data.limits.members} membros</Body>
      {usage.data.counters ? <>
        <Body>Mensagens · {usage.data.counters.dms.consumed} de {usage.data.counters.dms.limit}</Body>
        <Body>Publicações · {usage.data.counters.publications.consumed} de {usage.data.counters.publications.limit}</Body>
      </> : null}
    </Card> : null}
    {notice ? <Body>{notice}</Body> : null}
    {action.error ? <Body error>{action.error}</Body> : null}
  </Screen>;
}

function ContactData({ api, back }: { api: Api; back: () => void }) {
  const [contact, setContact] = useState("");
  const [mode, setMode] = useState("username");
  const [notice, setNotice] = useState("");
  const action = useAction();
  const path = "/api/workspace/contact-data";
  const subject = { [mode]: contact.trim() };
  return <Screen title="Dados de contatos" subtitle="Exporte ou remova dados de um contato autorizado deste espaço.">
    <Button label="‹ Ajustes" secondary onPress={back} />
    <Choices value={mode} onChange={value => { setMode(value); setContact(""); }} options={[
      { value: "username", label: "Usuário Instagram" }, { value: "commenterId", label: "ID numérico" },
    ]} />
    <Field label={mode === "username" ? "Usuário do Instagram" : "ID numérico do contato"} value={contact} onChangeText={setContact}
      autoCapitalize="none" keyboardType={mode === "username" ? "default" : "number-pad"} />
    <Button label="Exportar JSON" secondary disabled={!contact.trim() || action.busy} onPress={() => void action.run(async () => {
      if (!(await Sharing.isAvailableAsync())) throw new Error("Compartilhamento indisponível neste dispositivo.");
      const data = await api(endpoint(path, subject));
      const dir = new Directory(Paths.cache, `ping-export-${Crypto.randomUUID()}`);
      dir.create();
      try {
        const file = new File(dir, "ping-chat-contato.json");
        file.create();
        file.write(JSON.stringify(data, null, 2));
        await Sharing.shareAsync(file.uri, { mimeType: "application/json", UTI: "public.json", dialogTitle: "Exportar dados do contato" });
      } finally { try { dir.delete(); } catch {} }
    })} />
    <Button label="Excluir dados do contato" secondary disabled={!contact.trim() || action.busy} onPress={() =>
      confirm("Excluir permanentemente?", "Confira a identidade do contato e o espaço de trabalho antes de continuar.", "Excluir dados",
        () => void action.run(async () => {
          await api(path, { method: "DELETE", body: { ...subject, confirm: "ERASE" } });
          setNotice("Solicitação processada para o contato informado.");
        }))} />
    {notice ? <Body>{notice}</Body> : null}
    {action.error ? <Body error>{action.error}</Body> : null}
  </Screen>;
}

type DiagnosticsData = {
  queueCounts: Record<string, number>;
  workerHealth: { status?: string; lastHeartbeat?: string } | null;
  operationalEvents: { id: string; source: string; level: string; message: string; createdAt: string }[];
  webhookFailures: { id: string; errorMessage: string | null }[];
  dmFailures: { id: string; errorMessage: string | null }[];
  tokenRefreshFailures: { id: string; message: string }[];
};
function Diagnostics({ api, session, back }: ScreenProps & { back: () => void }) {
  const query = useQuery<DiagnosticsData>(api, "/api/admin/diagnostics", 45_000);
  const preview = useQuery<{ recipients: number; configured: boolean }>(api, session.operator ? "/api/admin/broadcast" : null);
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [notice, setNotice] = useState("");
  const action = useAction();
  return <Screen title="Diagnósticos" refresh={query.refresh} refreshing={query.loading}>
    <Button label="‹ Ajustes" secondary onPress={back} />
    <QueryNotice {...query} retry={query.refresh} />
    {query.data ? <Card><Label>Fila de envios</Label>
      <Body>Em espera · {query.data.queueCounts.waiting ?? 0}</Body>
      <Body>Ativos · {query.data.queueCounts.active ?? 0}</Body>
      <Body>Agendados · {query.data.queueCounts.delayed ?? 0}</Body>
      <Body>Falhas · {query.data.queueCounts.failed ?? 0}</Body>
      {query.data.workerHealth?.status ? <Body>Worker · {query.data.workerHealth.status}</Body> : null}
    </Card> : null}
    {query.data?.webhookFailures.map(item => <Body key={item.id} error>Webhook · {item.errorMessage || "Falha"}</Body>)}
    {query.data?.dmFailures.map(item => <Body key={item.id} error>DM · {item.errorMessage || "Falha"}</Body>)}
    {query.data?.tokenRefreshFailures.map(item => <Body key={item.id} error>Conexão · {item.message}</Body>)}
    {query.data?.operationalEvents.map(item => <Card key={item.id}><Label>{item.source} · {item.level}</Label>
      <Body>{item.message} · {new Date(item.createdAt).toLocaleString("pt-BR")}</Body>
    </Card>)}
    {session.operator ? <Card><Label>Comunicado da plataforma</Label>
      <QueryNotice {...preview} retry={preview.refresh} />
      {preview.data?.configured ? <>
        <Body>Destinatários com e-mail verificado · {preview.data.recipients}</Body>
        <Field label="Assunto" value={subject} onChangeText={setSubject} maxLength={150} />
        <Field label="Mensagem" value={message} onChangeText={setMessage} maxLength={5000} multiline />
        <Button label="Enviar comunicado" disabled={action.busy || subject.trim().length < 3 || message.trim().length < 10}
          onPress={() => confirm("Enviar comunicado?", `A mensagem será enviada a ${preview.data?.recipients ?? 0} pessoa(s).`, "Enviar",
            () => void action.run(async () => {
              const result = await api<{ sent: number; failed: number }>("/api/admin/broadcast", {
                method: "POST", body: { subject, message, confirm: "SEND" },
              });
              setNotice(`${result.sent} enviados · ${result.failed} falhas`); setSubject(""); setMessage(""); preview.refresh();
            }))} />
      </> : null}
      {notice ? <Body>{notice}</Body> : null}
      {action.error ? <Body error>{action.error}</Body> : null}
    </Card> : null}
  </Screen>;
}

type ZernioData = { configured: boolean; profileId: string | null; webhookReady?: boolean;
  profiles: { id: string; name: string }[]; accounts: { id: string; username?: string; name?: string; connected: boolean }[] };
function Zernio({ api, back }: { api: Api; back: () => void }) {
  const path = "/api/zernio/settings";
  const query = useQuery<ZernioData>(api, path);
  const [key, setKey] = useState("");
  const action = useAction();
  const result = query.data;
  return <Screen title="Integrações avançadas" refresh={query.refresh} refreshing={query.loading}>
    <Button label="‹ Ajustes" secondary onPress={back} />
    <QueryNotice {...query} retry={query.refresh} />
    {result ? <Card><Label>Zernio</Label>
      {!result.configured ? <>
        <Field label="Chave da API" value={key} onChangeText={setKey} secureTextEntry autoComplete="off"
          autoCapitalize="none" autoCorrect={false} editable={!action.busy} />
        <Button label="Salvar chave" disabled={action.busy || key.trim().length < 10} onPress={() => void action.run(async () => {
          await api(path, { method: "POST", body: { apiKey: key.trim() } }); setKey(""); query.refresh();
        })} />
      </> : <>
        <Body>{result.webhookReady ? "Webhook configurado" : "Selecione um perfil para configurar o webhook."}</Body>
        {result.profiles.map(profile => <Button key={profile.id} label={profile.name}
          secondary={profile.id !== result.profileId} disabled={action.busy || profile.id === result.profileId}
          onPress={() => void action.run(async () => { await api(path, { method: "PUT", body: { profileId: profile.id } }); query.refresh(); })} />)}
        {result.profileId ? <Button label="Autorizar Instagram no Zernio" disabled={action.busy}
          onPress={() => void action.run(async () => {
            const { authUrl } = await api<{ authUrl: string }>("/api/zernio/connect", { method: "POST" });
            await openHttps(authUrl);
          })} /> : null}
        {result.accounts.map(account => <Button key={account.id} label={`${account.connected ? "Conectado" : "Importar"} · ${account.username ?? account.name ?? "Instagram"}`}
          secondary disabled={action.busy || account.connected} onPress={() => void action.run(async () => {
            await api("/api/zernio/accounts", { method: "POST", body: { accountId: account.id } }); query.refresh();
          })} />)}
        <Button label="Remover Zernio" secondary disabled={action.busy}
          onPress={() => confirm("Remover Zernio?", "O servidor verifica se ainda existem contas vinculadas.", "Remover",
            () => void action.run(async () => { await api(path, { method: "DELETE" }); query.refresh(); }))} />
      </>}
    </Card> : null}
    {action.error ? <Body error>{action.error}</Body> : null}
  </Screen>;
}
