import { useRef, useState } from "react";
import * as Crypto from "expo-crypto";
import { Alert } from "react-native";
import { accountsPath, endpoint, type AccountsResponse } from "./api";
import type { ScreenProps } from "./App";
import { AccountChoice } from "./dashboard";
import { Body, Button, Card, Field, Label, QueryNotice, Screen, useAction, useQuery } from "./ui";

type Conversation = {
  id: string; detailsUnavailable?: boolean; contact: { id: string; username: string | null }; updatedTime: string | null;
  lastMessage: { text: string; fromMe: boolean } | null;
};
type Message = { id: string; text: string; fromMe: boolean; fromUsername: string | null; createdTime: string | null };

export function Inbox({ api, session, go }: ScreenProps) {
  const [account, setAccount] = useState("");
  const [selected, setSelected] = useState<Conversation | null>(null);
  const [filter, setFilter] = useState("");
  const accounts = useQuery<AccountsResponse>(api, accountsPath);
  const accountId = account || accounts.data?.selectedInstagramAccountId || "";
  const path = accountId ? endpoint("/api/instagram/conversations", { instagramAccountId: accountId }) : null;
  const list = useQuery<{ conversations: Conversation[] }>(api, selected ? null : path, 15_000);

  if (selected) return <Thread key={selected.id} api={api} conversation={selected} accountId={accountId}
    maySend={session.workspace.role !== "MEMBER"} back={() => setSelected(null)} />;

  const visible = list.data?.conversations.filter(item => [item.contact.username, item.lastMessage?.text].some(
    text => text?.toLowerCase().includes(filter.trim().toLowerCase()))) ?? [];
  return <Screen title="Caixa de entrada" refresh={() => { accounts.refresh(); list.refresh(); }} refreshing={list.loading}>
    <QueryNotice {...accounts} retry={accounts.refresh} />
    <AccountChoice value={accountId} accounts={accounts.data?.instagramAccounts ?? []} onChange={setAccount} />
    {accounts.data && !accountId ? <Button label="Conectar Instagram" onPress={() => go("settings")} /> : null}
    {accountId ? <Field label="Buscar conversa" value={filter} onChangeText={setFilter} /> : null}
    <QueryNotice {...list} retry={list.refresh} />
    {list.data && !visible.length ? <Body>Nenhuma conversa encontrada.</Body> : null}
    {visible.map(item => <Card key={item.id}>
      <Label>{item.contact.username ? `@${item.contact.username}` : "Conversa do Instagram"}</Label>
      <Body>{item.lastMessage?.text || "Sem prévia da mensagem"}</Body>
      <Button label="Abrir conversa" secondary onPress={() => setSelected(item)} />
    </Card>)}
  </Screen>;
}

function Thread({ api, conversation, accountId, maySend, back }: {
  api: ScreenProps["api"]; conversation: Conversation; accountId: string; maySend: boolean; back: () => void;
}) {
  const query = useQuery<{ messages: Message[] }>(api, endpoint(`/api/instagram/conversations/${encodeURIComponent(conversation.id)}`, { instagramAccountId: accountId }), 12_000);
  const action = useAction();
  const [text, setText] = useState("");
  const retry = useRef<{ text: string; id: string } | null>(null);
  async function send() {
    await action.run(async () => {
      const message = text.trim();
      const requestId = retry.current?.text === message ? retry.current.id : Crypto.randomUUID();
      retry.current = { text: message, id: requestId };
      await api("/api/instagram/conversations", { method: "POST", body: { instagramAccountId: accountId,
        recipientId: conversation.contact.id, text: message, requestId } });
      retry.current = null;
      setText("");
      query.refresh();
    });
  }
  return <Screen title={conversation.contact.username ? `@${conversation.contact.username}` : "Conversa"}
    refresh={query.refresh} refreshing={query.loading}>
    <Button label="‹ Conversas" secondary onPress={back} />
    <QueryNotice {...query} retry={query.refresh} />
    {query.data?.messages.map(message => <Card key={message.id}>
      <Label>{message.fromMe ? "Você" : message.fromUsername ?? conversation.contact.username ?? "Contato"}</Label>
      <Body>{message.text || "Mensagem com mídia ou texto indisponível."}</Body>
      {message.createdTime ? <Body>{new Date(message.createdTime).toLocaleString("pt-BR")}</Body> : null}
    </Card>)}
    {maySend && conversation.contact.id ? <Card>
      <Field label="Mensagem" multiline maxLength={1000} value={text} onChangeText={setText} editable={!action.busy} />
      {action.error ? <Body error>{action.error}</Body> : null}
      <Button label={action.busy ? "Enviando…" : "Enviar mensagem"} disabled={action.busy || !text.trim()}
        onPress={() => {
          if (retry.current?.text === text.trim()) {
            Alert.alert("Verificar entrega", "Atualize a conversa e confirme que a mensagem ainda precisa ser enviada.", [
              { text: "Atualizar", onPress: query.refresh },
              { text: "Repetir envio", onPress: () => void send() },
            ]);
          } else void send();
        }} />
    </Card> : null}
  </Screen>;
}
