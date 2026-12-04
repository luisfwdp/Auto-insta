import { type NextRequest } from "next/server";
import { auth } from "@/lib/auth";
import { requestLimitResponse } from "@/lib/api/request-rate-limit";
import { requestIp } from "@/lib/api/request-ip";
import { MOBILE_CODE, MOBILE_NO_STORE, issueMobileCode, mobileEnabled } from "@/lib/mobile/session";

export async function GET(request: NextRequest) {
  if (!mobileEnabled()) return new Response(null, { status: 404, headers: MOBILE_NO_STORE });
  const denied = await requestLimitResponse("authVerify", requestIp(request.headers));
  if (denied) return denied;
  const challenge = request.nextUrl.searchParams.get("challenge") ?? "";
  const variant = request.nextUrl.searchParams.get("variant");
  if (!MOBILE_CODE.test(challenge) || (variant !== "development" && variant !== "preview" && variant !== "production")) {
    return new Response("Link inválido.", { status: 400, headers: MOBILE_NO_STORE });
  }
  const session = await auth();
  if (!session?.user?.id) return new Response("Link expirado. Solicite um novo no aplicativo.", { status: 401, headers: MOBILE_NO_STORE });

  const code = await issueMobileCode(session.user.id, challenge).catch(() => null);
  if (!code) return new Response("Acesso temporariamente indisponível.", { status: 503, headers: MOBILE_NO_STORE });

  const suffix = variant === "production" ? "" : variant === "preview" ? ".preview" : ".dev";
  const url = `pingchatmobile${suffix}://auth?code=${code}`;
  return new Response(`<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Ping Chat</title><body><main><h1>Continue no Ping Chat</h1><p>Abra o aplicativo neste dispositivo para concluir o acesso.</p><a href="${url}">Abrir Ping Chat</a></main></body></html>`, {
    headers: {
      ...MOBILE_NO_STORE,
      "Content-Type": "text/html; charset=utf-8",
      "Referrer-Policy": "no-referrer",
      "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'; form-action 'none'; base-uri 'none'",
    },
  });
}
