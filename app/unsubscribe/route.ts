import { prisma } from "@/lib/db/client";
import { verifyUnsubscribeToken } from "@/lib/email/unsubscribe";
import { escapeHtml } from "@/lib/email/send";

// Public on purpose: the signed link in the email is the only credential, so a
// person can stop announcements without signing in.
function page(title: string, body: string, status = 200) {
  const html = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${escapeHtml(title)} - PING CHAT</title></head><body style="margin:0;background:#0B0B0B;color:#F5F5F5;font-family:system-ui,sans-serif"><main style="max-width:32rem;margin:0 auto;padding:4rem 1.25rem"><h1 style="font-size:1.5rem">${escapeHtml(title)}</h1>${body}<p><a style="color:#C7FF2F" href="/">Voltar ao PING CHAT</a></p></main></body></html>`;
  return new Response(html, { status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
}

function read(request: Request) {
  const params = new URL(request.url).searchParams;
  const userId = params.get("u") ?? "";
  const token = params.get("t") ?? "";
  return { userId, token, valid: verifyUnsubscribeToken(userId, token) };
}

const invalid = () => page("Link inválido", "<p>Este link de descadastro não é válido. Escreva para contato@pingchatbr.app e nós removemos você dos comunicados.</p>", 400);

// Showing the page never changes anything: mail scanners open links on their own.
export async function GET(request: Request) {
  const { userId, token, valid } = read(request);
  if (!valid) return invalid();
  const action = `/unsubscribe?u=${encodeURIComponent(userId)}&t=${encodeURIComponent(token)}`;
  return page("Cancelar comunicados", `<p>Você deixará de receber comunicados do PING CHAT. E-mails necessários para usar a conta, como o link de login e avisos de cobrança, continuam sendo enviados.</p><form method="post" action="${escapeHtml(action)}"><button type="submit" style="background:#C7FF2F;color:#0B0B0B;border:0;border-radius:4px;padding:.75rem 1.25rem;font-weight:600;font-size:1rem;cursor:pointer">Confirmar descadastro</button></form>`);
}

/** The confirmation button and the one-click request sent by mail providers. */
export async function POST(request: Request) {
  const { userId, valid } = read(request);
  if (!valid) return invalid();
  // A signed link for a user that no longer exists has nothing to record.
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true } });
  if (user) await prisma.announcementOptOut.upsert({ where: { userId }, create: { userId }, update: {} });
  return page("Descadastro confirmado", "<p>Você não receberá mais comunicados do PING CHAT.</p>");
}
