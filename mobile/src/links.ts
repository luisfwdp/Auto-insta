import { Alert, Linking } from "react-native";
import { apiOrigin } from "./api";

export function openPublic(path: string) {
  const url = new URL(path, apiOrigin);
  if (url.origin !== apiOrigin) return;
  void Linking.openURL(url.href).catch(() => Alert.alert("Não foi possível abrir o navegador."));
}

export async function openHttps(href: string) {
  const url = new URL(href);
  if (url.protocol !== "https:" || url.username || url.password) throw new Error("Endereço inválido.");
  await Linking.openURL(url.href);
}
