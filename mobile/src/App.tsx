import { useEffect, useMemo, useRef, useState } from "react";
import { BackHandler, Image, Linking, StyleSheet, Text, View } from "react-native";
import Constants from "expo-constants";
import * as Crypto from "expo-crypto";
import * as SecureStore from "expo-secure-store";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { ApiError, makeApi, type Api, type Credentials, type Session } from "./api";
import { Body, Button, colors, Field, QueryNotice, Screen, useAction, useQuery } from "./ui";
import { Activity, Dashboard, Overview } from "./dashboard";
import { Campaigns } from "./campaigns";
import { Inbox } from "./inbox";
import { Publishing } from "./publishing";
import { Settings } from "./settings";
import { openPublic } from "./links";

const publicApi = makeApi();
const credentialKey = "ping-chat-credentials";
const verifierKey = "ping-chat-login-verifier";
const variant = Constants.expoConfig?.extra?.variant ?? "development";
const suffix = variant === "production" ? "" : variant === "preview" ? ".preview" : ".dev";
const expectedScheme = `pingchatmobile${suffix}:`;
const secureOptions = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };

type Tab = "dashboard" | "campaigns" | "inbox" | "publishing" | "settings";
export type Route = Tab | "overview" | "logs";
export type ScreenProps = { api: Api; session: Session; go: (route: Route) => void; refreshSession: () => void };

const tabs: Array<{ route: Tab; label: string }> = [
  { route: "dashboard", label: "Painel" },
  { route: "campaigns", label: "Campanhas" },
  { route: "inbox", label: "Inbox" },
  { route: "publishing", label: "Publicar" },
  { route: "settings", label: "Ajustes" },
];

function base64url(value: string) {
  return value.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function Login({ exchangeError }: { exchangeError: string | null }) {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const action = useAction();

  async function requestLink() {
    await action.run(async () => {
      const bytes = await Crypto.getRandomBytesAsync(32);
      const verifier = base64url(btoa(String.fromCharCode(...bytes)));
      const challenge = base64url(await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, verifier,
        { encoding: Crypto.CryptoEncoding.BASE64 }));
      await SecureStore.setItemAsync(verifierKey, verifier, secureOptions);
      await publicApi("/api/mobile/auth/request", { method: "POST", body: { email: email.trim(), challenge, variant } });
      setSent(true);
    });
  }

  return <Screen title="Ping Chat" subtitle="Automação e publicação para seu Instagram profissional.">
    <Image source={require("../assets/brand.png")} style={layout.logo} accessibilityIgnoresInvertColors />
    <Field label="Seu e-mail" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none"
      autoCorrect={false} autoComplete="email" textContentType="emailAddress" onSubmitEditing={() => { if (email.includes("@")) void requestLink(); }} />
    {action.error || exchangeError ? <Body error>{action.error || exchangeError}</Body> : null}
    {sent ? <Body>Abra o link recebido no e-mail neste dispositivo e toque em Abrir Ping Chat. O mesmo acesso serve para entrar ou criar sua conta, conforme a disponibilidade de cadastro.</Body> : null}
    <Button label={sent ? "Reenviar link" : "Receber link de acesso"} disabled={action.busy || !email.includes("@")} onPress={() => void requestLink()} />
    <Button label="Política de privacidade" secondary onPress={() => openPublic("/privacy")} />
    <Button label="Termos de uso" secondary onPress={() => openPublic("/terms")} />
  </Screen>;
}

function LoginFlow() {
  const [credentials, setCredentials] = useState<Credentials | null>(null);
  const [hydrated, setHydrated] = useState(false);
  const [exchangeError, setExchangeError] = useState<string | null>(null);
  const exchanging = useRef(false);

  useEffect(() => {
    let mounted = true;
    void SecureStore.getItemAsync(credentialKey, secureOptions).then(raw => {
      if (!raw || !mounted) return;
      const saved = JSON.parse(raw) as Credentials;
      if (/^pingmobile\.[A-Za-z0-9_-]{43}$/.test(saved.token) && Date.parse(saved.expires) > Date.now()) {
        setCredentials(saved);
      }
    }).catch(() => {
      if (mounted) setExchangeError("Não foi possível restaurar a sessão. Solicite um novo link.");
    }).finally(() => { if (mounted) setHydrated(true); });
    return () => { mounted = false; };
  }, []);

  useEffect(() => {
    if (!hydrated || credentials) return;
    let mounted = true;
    async function exchange(href: string | null | undefined) {
      if (!href || exchanging.current) return;
      let url: URL;
      try { url = new URL(href); } catch { return; }
      const code = url.searchParams.get("code");
      if (url.protocol !== expectedScheme || url.hostname !== "auth" || url.username || url.password ||
        url.port || (url.pathname && url.pathname !== "/") || !code || !/^[A-Za-z0-9_-]{43}$/.test(code)) return;
      exchanging.current = true;
      setExchangeError(null);
      try {
        const verifier = await SecureStore.getItemAsync(verifierKey, secureOptions);
        if (!verifier) throw new Error("Solicite um link pelo aplicativo neste dispositivo.");
        const result = await publicApi<Credentials>("/api/mobile/auth/exchange", { method: "POST", body: { code, verifier } });
        await SecureStore.setItemAsync(credentialKey, JSON.stringify(result), secureOptions);
        await SecureStore.deleteItemAsync(verifierKey, secureOptions).catch(() => {});
        if (mounted) setCredentials(result);
      } catch (error) {
        if (mounted) setExchangeError(error instanceof ApiError && error.status === 401
          ? "O link expirou ou pertence a outra tentativa. Solicite um novo link."
          : error instanceof Error ? error.message : "Não foi possível completar o acesso.");
      } finally {
        exchanging.current = false;
      }
    }
    const subscription = Linking.addEventListener("url", event => void exchange(event.url));
    void Linking.getInitialURL().then(exchange);
    return () => { mounted = false; subscription.remove(); };
  }, [credentials, hydrated]);

  async function clear() {
    await SecureStore.deleteItemAsync(credentialKey, secureOptions);
    await SecureStore.deleteItemAsync(verifierKey, secureOptions).catch(() => {});
    setCredentials(null);
  }

  if (!hydrated) return <Screen title="Ping Chat"><QueryNotice loading error={null} retry={() => {}} /></Screen>;
  return credentials ? <SignedIn key={credentials.token} credentials={credentials} onExit={clear} />
    : <Login exchangeError={exchangeError} />;
}

function SignedIn({ credentials, onExit }: { credentials: Credentials; onExit: () => Promise<void> }) {
  const authApi = useMemo(() => makeApi(credentials.token), [credentials.token]);
  const sessionQuery = useQuery<Session>(authApi, "/api/mobile/session", 30_000);
  const session = sessionQuery.data;
  const [stack, setStack] = useState<Route[]>(["dashboard"]);
  const route = stack.at(-1) ?? "dashboard";
  const sessionRefresh = useRef(sessionQuery.refresh);
  useEffect(() => { sessionRefresh.current = sessionQuery.refresh; }, [sessionQuery.refresh]);

  const api = useMemo<Api>(() => {
    const scoped = makeApi(credentials.token, session?.workspace.id);
    return async <T,>(path: string, options?: Parameters<Api>[1]) => {
      try {
        return await scoped<T>(path, options);
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) sessionRefresh.current();
        throw error;
      }
    };
  }, [credentials.token, session?.workspace.id]);
  const exitAction = useAction();

  useEffect(() => {
    const event = BackHandler.addEventListener("hardwareBackPress", () => {
      if (stack.length < 2) return false;
      setStack(current => current.slice(0, -1));
      return true;
    });
    return () => event.remove();
  }, [stack.length]);

  async function signOut(localOnly = false) {
    await exitAction.run(async () => {
      if (!localOnly) await authApi("/api/mobile/session", { method: "DELETE" });
      await onExit();
    });
  }

  if (!session || sessionQuery.error === "Atualize a sessão e tente novamente.") {
    return <Screen title="Sessão" refresh={sessionQuery.refresh} refreshing={sessionQuery.loading}>
      <QueryNotice {...sessionQuery} retry={sessionQuery.refresh} />
      {exitAction.error ? <Body error>{exitAction.error}</Body> : null}
      <Button label="Encerrar sessão" secondary disabled={exitAction.busy}
        onPress={() => void signOut(sessionQuery.error === "Atualize a sessão e tente novamente.")} />
    </Screen>;
  }

  const go = (next: Route) => setStack(current => current.at(-1) === next ? current : [...current, next]);
  const props: ScreenProps = { api, session, go, refreshSession: sessionQuery.refresh };
  let screen;
  switch (route) {
    case "campaigns": screen = <Campaigns {...props} />; break;
    case "inbox": screen = <Inbox {...props} />; break;
    case "publishing": screen = <Publishing {...props} />; break;
    case "settings": screen = <Settings {...props} onSignOut={() => void signOut()} signOutError={exitAction.error} signOutBusy={exitAction.busy} />; break;
    case "overview": screen = <Overview {...props} />; break;
    case "logs": screen = <Activity {...props} />; break;
    default: screen = <Dashboard {...props} />;
  }

  return <>
    <View style={layout.header}>
      {stack.length > 1 ? <Button label="‹ Voltar" secondary onPress={() => setStack(current => current.slice(0, -1))} />
        : <Image source={require("../assets/brand.png")} style={layout.headerLogo} accessibilityIgnoresInvertColors />}
      <Text style={layout.workspace} numberOfLines={1}>{session.workspace.name}</Text>
    </View>
    {sessionQuery.error ? <Body error>{sessionQuery.error}</Body> : null}
    <View key={session.workspace.id + route} style={layout.fill}>{screen}</View>
    <View accessibilityRole="tablist" style={layout.nav}>
      {tabs.map(tab => <Button key={tab.route} label={tab.label} secondary={route !== tab.route} selected={route === tab.route}
        onPress={() => setStack(tab.route === "dashboard" ? ["dashboard"] : ["dashboard", tab.route])} />)}
    </View>
  </>;
}

export function App() {
  return <SafeAreaProvider><SafeAreaView style={layout.safe}><StatusBar style="light" /><LoginFlow /></SafeAreaView></SafeAreaProvider>;
}

const layout = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  fill: { flex: 1 },
  logo: { width: 88, height: 88, borderRadius: 20 },
  headerLogo: { width: 40, height: 40, borderRadius: 10 },
  header: { flexDirection: "row", alignItems: "center", gap: 12, borderBottomWidth: 1, borderColor: colors.line, paddingHorizontal: 18, paddingVertical: 8 },
  workspace: { color: colors.text, fontSize: 16, fontWeight: "700", flex: 1 },
  nav: { flexDirection: "row", justifyContent: "space-evenly", flexWrap: "wrap", gap: 4, padding: 6, borderTopWidth: 1, borderColor: colors.line, backgroundColor: colors.bg },
});
