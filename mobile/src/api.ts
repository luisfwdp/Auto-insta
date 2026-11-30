import Constants from "expo-constants";

const configuredOrigin: unknown = Constants.expoConfig?.extra?.apiOrigin;
if (typeof configuredOrigin !== "string") throw new Error("Origem HTTPS do Ping Chat ausente.");
export const apiOrigin = configuredOrigin;
export type User = { id: string; name: string | null; email: string | null };
export type Workspace = { id: string; name: string; role: "OWNER" | "ADMIN" | "MEMBER" };
export type Session = { user: User; workspace: Workspace; billingEnabled: boolean; operator: boolean };
export type Credentials = { token: string; expires: string };
export type Account = { id: string; username: string; name?: string | null; instagramId: string; canInviteReelCollaborators?: boolean };
export type Api = <T>(path: string, options?: Options) => Promise<T>;

type Options = {
  method?: "POST" | "PATCH" | "PUT" | "DELETE";
  body?: unknown;
  signal?: AbortSignal;
  unscoped?: boolean;
  raw?: boolean;
};

export class ApiError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

export function makeApi(token?: string, workspaceId?: string): Api {
  return async function request<T>(path: string, options: Options = {}): Promise<T> {
    if (!path.startsWith("/api/") || new URL(path, apiOrigin).origin !== apiOrigin) {
      throw new Error("Endereço inválido.");
    }
    const controller = new AbortController();
    const abort = () => controller.abort();
    options.signal?.addEventListener("abort", abort);
    if (options.signal?.aborted) abort();
    const timeout = setTimeout(abort, path.startsWith("/api/instagram/overview") ? 65_000 : 20_000);
    try {
      let response: Response;
      try {
        response = await fetch(apiOrigin + path, {
          method: options.method ?? "GET",
          headers: {
            Accept: "application/json",
            Origin: apiOrigin,
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
            ...(workspaceId && !options.unscoped ? { "x-cria-workspace-id": workspaceId } : {}),
            ...(options.body !== undefined ? { "Content-Type": "application/json" } : {}),
          },
          body: options.body === undefined ? undefined : JSON.stringify(options.body),
          credentials: "omit",
          redirect: "error",
          signal: controller.signal,
        });
      } catch {
        throw new ApiError(0, options.method
          ? "A resposta não chegou. Confira os dados no painel antes de repetir esta ação."
          : "Não foi possível conectar. Confira a internet e tente novamente.");
      }
      const result = await response.json().catch(() => null);
      if (!response.ok || !result || result.success === false) {
        const message = response.status === 401 ? "Atualize a sessão e tente novamente."
          : response.status === 403 ? "Seu perfil não tem permissão para esta ação."
          : response.status === 429 ? "Muitas solicitações. Tente novamente em instantes."
          : response.status === 404 ? "Recurso indisponível neste ambiente."
          : typeof result?.error === "string" && response.status < 500 ? result.error
          : "O servidor não concluiu a solicitação.";
        throw new ApiError(response.status, message);
      }
      return (options.raw ? result : result.data) as T;
    } finally {
      clearTimeout(timeout);
      options.signal?.removeEventListener("abort", abort);
    }
  };
}

export function endpoint(path: string, params: Record<string, string | undefined>) {
  const query = new URLSearchParams();
  for (const [name, value] of Object.entries(params)) if (value) query.set(name, value);
  const search = query.toString();
  return search ? `${path}?${search}` : path;
}

export const accountsPath = "/api/instagram/accounts";
export type AccountsResponse = { instagramAccounts: Account[]; selectedInstagramAccountId: string | null };
