import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import {
  ActivityIndicator, AppState, KeyboardAvoidingView, Platform, Pressable, RefreshControl, ScrollView,
  StyleSheet, Switch, Text, TextInput, View, type TextInputProps,
} from "react-native";
import type { Api } from "./api";

export const colors = { bg: "#0B0B0B", panel: "#1A1A1A", text: "#F5F5F5", muted: "#B5B5B5", line: "#393939", accent: "#C7FF2F", error: "#FFABAB" };

export function Label({ children }: { children: ReactNode }) {
  return <Text style={styles.label}>{children}</Text>;
}

export function Body({ children, error = false }: { children: ReactNode; error?: boolean }) {
  return <Text accessibilityRole={error ? "alert" : undefined} accessibilityLiveRegion={error ? "polite" : undefined}
    style={[styles.body, error && styles.error]}>{children}</Text>;
}

export function Card({ children }: { children: ReactNode }) {
  return <View style={styles.card}>{children}</View>;
}

export function Button({ label, onPress, secondary, disabled, selected }: {
  label: string; onPress: () => void; secondary?: boolean; disabled?: boolean; selected?: boolean;
}) {
  return <Pressable accessibilityRole="button" accessibilityState={{ disabled, selected }} disabled={disabled}
    onPress={onPress} style={({ pressed }) => [styles.button, secondary && styles.secondary, (pressed || disabled) && styles.dim]}>
    <Text style={[styles.buttonText, secondary && styles.secondaryText]}>{label}</Text>
  </Pressable>;
}

export function Field({ label, ...props }: TextInputProps & { label: string }) {
  return <View style={styles.field}>
    <Text style={styles.fieldLabel}>{label}</Text>
    <TextInput accessibilityLabel={label} placeholderTextColor={colors.muted} selectionColor={colors.accent}
      style={[styles.input, props.multiline && styles.multiline]} {...props} />
  </View>;
}

export function Toggle({ label, value, onChange, disabled }: { label: string; value: boolean; onChange: (value: boolean) => void; disabled?: boolean }) {
  return <View style={styles.toggle}>
    <Text style={styles.fieldLabel}>{label}</Text>
    <Switch accessibilityLabel={label} value={value} onValueChange={onChange} disabled={disabled} trackColor={{ true: "#77991B" }} />
  </View>;
}

export function Choices<T extends string>({ value, onChange, options }: {
  value: T; onChange: (value: T) => void; options: Array<{ value: T; label: string }>;
}) {
  return <View style={styles.choices}>{options.map(option => <Button key={option.value} label={option.label}
    selected={value === option.value} secondary={value !== option.value} onPress={() => onChange(option.value)} />)}</View>;
}

export function Screen({ title, subtitle, children, refresh, refreshing = false }: {
  title: string; subtitle?: string; children: ReactNode; refresh?: () => void; refreshing?: boolean;
}) {
  return <KeyboardAvoidingView style={styles.fill} behavior={Platform.OS === "ios" ? "padding" : undefined}>
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.screen} refreshControl={refresh ?
      <RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.accent} colors={[colors.accent]} /> : undefined}>
      <Text accessibilityRole="header" style={styles.title}>{title}</Text>
      {subtitle ? <Body>{subtitle}</Body> : null}
      {children}
    </ScrollView>
  </KeyboardAvoidingView>;
}

export function QueryNotice({ loading, error, retry }: { loading: boolean; error: string | null; retry: () => void }) {
  if (error) return <Card><Body error>{error}</Body><Button label="Tentar novamente" secondary onPress={retry} /></Card>;
  return loading ? <ActivityIndicator color={colors.accent} accessibilityLabel="Carregando" /> : null;
}

export function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : "A solicitação falhou.";
}

/** Scope the cache to the mounted screen and abort stale results on context changes. */
export function useQuery<T>(api: Api, path: string | null, polling = 0, raw = false) {
  const active = useRef<AbortController | null>(null);
  const [result, setResult] = useState<{ path: string; data: T } | null>(null);
  const [loading, setLoading] = useState(Boolean(path));
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async (quiet = false) => {
    if (!path || (quiet && active.current)) return;
    active.current?.abort();
    const task = new AbortController();
    active.current = task;
    if (!quiet) setLoading(true);
    setError(null);
    try {
      const data = await api<T>(path, { signal: task.signal, raw });
      if (!task.signal.aborted) setResult({ path, data });
    } catch (cause) {
      if (!task.signal.aborted) setError(errorMessage(cause));
    } finally {
      if (active.current === task) {
        active.current = null;
        if (!task.signal.aborted) setLoading(false);
      }
    }
  }, [api, path, raw]);

  useEffect(() => {
    if (!path) return;
    void refresh();
    const subscription = AppState.addEventListener("change", state => {
      if (state === "active") void refresh(true);
    });
    const timer = polling ? setInterval(() => {
      if (AppState.currentState === "active") void refresh(true);
    }, polling) : undefined;
    return () => {
      subscription.remove();
      clearInterval(timer);
      active.current?.abort();
      active.current = null;
    };
  }, [path, polling, refresh]);

  return { data: path && result?.path === path ? result.data : null, loading: Boolean(path) && loading, error, refresh: () => void refresh() };
}

export function useAction() {
  const running = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function run(task: () => Promise<void>) {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError(null);
    try {
      await task();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      running.current = false;
      setBusy(false);
    }
  }
  return { busy, error, run };
}

export const styles = StyleSheet.create({
  fill: { flex: 1 },
  screen: { width: "100%", maxWidth: 760, alignSelf: "center", padding: 20, paddingBottom: 32, gap: 14 },
  title: { fontSize: 32, fontWeight: "800", color: colors.text, letterSpacing: -1 },
  label: { color: colors.text, fontSize: 17, fontWeight: "700" },
  body: { color: colors.muted, fontSize: 15, lineHeight: 22 },
  error: { color: colors.error },
  field: { gap: 6 },
  fieldLabel: { color: colors.text, fontSize: 15, fontWeight: "600", flexShrink: 1 },
  input: { minHeight: 48, borderWidth: 1, borderColor: colors.line, borderRadius: 10, padding: 12, color: colors.text, backgroundColor: colors.bg, fontSize: 16 },
  multiline: { minHeight: 86, textAlignVertical: "top" },
  card: { backgroundColor: colors.panel, borderWidth: 1, borderColor: colors.line, borderRadius: 14, padding: 14, gap: 10 },
  choices: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  toggle: { minHeight: 48, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 },
  button: { minHeight: 48, justifyContent: "center", alignItems: "center", borderRadius: 10, backgroundColor: colors.accent, paddingVertical: 10, paddingHorizontal: 13 },
  secondary: { backgroundColor: colors.panel, borderWidth: 1, borderColor: colors.line },
  dim: { opacity: 0.55 },
  buttonText: { fontSize: 14, textAlign: "center", color: colors.bg, fontWeight: "700" },
  secondaryText: { color: colors.text },
});
