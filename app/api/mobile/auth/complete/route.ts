import { type NextRequest } from "next/server";
import { auth } from "@/lib/auth";
import { isEmailAllowedToSignIn } from "@/lib/env";
import { isMobileLoginVariant, mobileLoginScheme } from "@/lib/mobile/login-contract";
import { requestLimitResponse } from "@/lib/api/request-rate-limit";
import { requestIp } from "@/lib/api/request-ip";
import { MOBILE_CODE, MOBILE_NO_STORE, issueMobileCode, mobileEnabled } from "@/lib/mobile/session";

export async function GET(request: NextRequest) {
  if (!mobileEnabled()) return new Response(null, { status: 404, headers: MOBILE_NO_STORE });
  const denied = await requestLimitResponse("authVerify", requestIp(request.headers));
  if (denied) return denied;
  const challenge = request.nextUrl.searchParams.get("challenge") ?? "";
  const variant = request.nextUrl.searchParams.get("variant");
  const attempt = request.nextUrl.searchParams.get("attempt") ?? "";
  if (!MOBILE_CODE.test(challenge) || !MOBILE_CODE.test(attempt) || !isMobileLoginVariant(variant)) {
    return new Response("Link inválido.", { status: 400, headers: MOBILE_NO_STORE });
  }
  const session = await auth();
  const expired = () => new Response("Link inválido ou expirado. Solicite um novo no aplicativo.", { status: 401, headers: MOBILE_NO_STORE });
  if (!session?.user?.id || !session.user.email || !isEmailAllowedToSignIn(session.user.email)) return expired();

  let code: string | null;
  try {
    code = await issueMobileCode({ id: session.user.id, email: session.user.email }, attempt, challenge, variant);
  } catch {
    return new Response("Acesso temporariamente indisponível.", { status: 503, headers: MOBILE_NO_STORE });
  }
  if (!code) return expired();

  const url = `${mobileLoginScheme(variant)}://auth?code=${code}`;
  return new Response(`<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Ping Chat</title><body><main><h1>Continue no Ping Chat</h1><p>Abra o aplicativo neste dispositivo para concluir o acesso.</p><a href="${url}">Abrir Ping Chat</a></main></body></html>`, {
    headers: {
      ...MOBILE_NO_STORE,
      "Content-Type": "text/html; charset=utf-8",
      "Referrer-Policy": "no-referrer",
      "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'; form-action 'none'; base-uri 'none'",
    },
  });
}
