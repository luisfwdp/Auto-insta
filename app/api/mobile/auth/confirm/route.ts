import type { NextRequest } from "next/server";
import { getBaseUrl } from "@/lib/env";
import { mobileEmailCallback } from "@/lib/mobile/email-confirmation";
import { MOBILE_NO_STORE, mobileEnabled } from "@/lib/mobile/session";
import { mobileConfirmationPolicy, mobileConfirmationReferrerPolicy, mobileConfirmationStyle } from "./page-security.mjs";

// Declare the same policy in the document so WebKit applies it to form submissions.
const headers = { ...MOBILE_NO_STORE, "Referrer-Policy": mobileConfirmationReferrerPolicy };

function invalidLink() {
  return new Response("Link inválido. Solicite um novo no aplicativo.", { status: 400, headers });
}

export function GET(request: NextRequest) {
  if (!mobileEnabled()) return new Response(null, { status: 404, headers });
  const base = URL.parse(getBaseUrl());
  if (!base || !mobileEmailCallback(request.nextUrl.searchParams, base)) return invalidLink();

  return new Response(`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="${mobileConfirmationReferrerPolicy}"><title>Confirmar acesso ao Ping Chat</title><style>${mobileConfirmationStyle}</style></head><body><main><h1>Confirme seu acesso</h1><p>Continue para abrir o Ping Chat neste dispositivo.</p><form method="post"><button type="submit">Confirmar acesso</button></form></main></body></html>`, {
    headers: {
      ...headers,
      "Content-Type": "text/html; charset=utf-8",
      "Content-Security-Policy": mobileConfirmationPolicy,
    },
  });
}

export function POST(request: NextRequest) {
  if (!mobileEnabled()) return new Response(null, { status: 404, headers });
  const base = URL.parse(getBaseUrl());
  if (!base || request.headers.get("origin") !== base.origin) {
    return new Response(null, { status: 403, headers });
  }

  const callback = mobileEmailCallback(request.nextUrl.searchParams, base);
  if (!callback) return invalidLink();
  return new Response(null, { status: 303, headers: { ...headers, Location: callback.href } });
}
