import { createHash, randomUUID } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { getRateLimitRedis } from "@/lib/api/rate-limit-store";
import { sendEmail, textToHtml } from "@/lib/email/send";
import { MOBILE_NO_STORE, getMobileIdentity, mobileEnabled, mobileSessionToken } from "@/lib/mobile/session";

const releaseLock = "if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) end return 0";

export async function POST(request: NextRequest) {
  const reply = (status: number) => NextResponse.json({ success: status === 202 }, { status, headers: MOBILE_NO_STORE });
  if (!mobileEnabled()) return reply(404);
  const recipient = process.env.PING_CHAT_PRIVACY_REQUEST_EMAIL?.trim();
  if (!recipient) return reply(503);
  const token = mobileSessionToken(request.headers.get("authorization"));
  if (!token) return reply(401);
  try {
    const user = await getMobileIdentity(token);
    if (!user?.email) return reply(401);
    const redis = await getRateLimitRedis();
    const key = `ping-mobile:deletion:v1:${createHash("sha256").update(user.id).digest("hex")}`;
    const attempt = randomUUID();
    const reserved = await redis.set(key, attempt, "EX", 3600, "NX");
    if (!reserved) return reply(await redis.get(key) === "accepted" ? 202 : 409);
    const text = `Solicitação de exclusão de conta iniciada no aplicativo.\n\nConta verificada: ${user.email}\nIdentificador: ${user.id}\nReferência: ${attempt}\n\nAcione o fluxo de privacidade do Ping Chat e confirme a conclusão com a pessoa titular.`;
    const delivery = await sendEmail({ to: recipient, subject: "Ping Chat — solicitação de exclusão de conta", text, html: textToHtml(text) });
    if (!delivery.ok) {
      await redis.eval(releaseLock, 1, key, attempt);
      return reply(503);
    }
    await redis.set(key, "accepted", "EX", 24 * 60 * 60, "XX");
    return reply(202);
  } catch {
    return reply(503);
  }
}
