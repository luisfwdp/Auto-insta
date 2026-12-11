import { appendFileSync } from "node:fs";

const mailbox = process.env.PING_CHAT_SMOKE_MAILBOX;
if (!mailbox || process.env.NODE_ENV === "production") throw new Error("The email capture is for the local development smoke test.");

const remoteFetch = globalThis.fetch.bind(globalThis);
globalThis.fetch = (input, init) => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  if (url === "https://api.resend.com/emails" && init?.method === "POST") {
    const message = JSON.parse(init.body);
    if (!/^mobile-(owner|member)-[0-9a-f-]+@example\.test$/.test(message.to) && message.to !== "mobile-privacy@example.test") {
      throw new Error("Refusing a non-fixture recipient");
    }
    appendFileSync(mailbox, JSON.stringify({ to: message.to, text: message.text }) + "\n", { mode: 0o600 });
    return Promise.resolve(Response.json({ id: "local-mail-capture" }));
  }
  return remoteFetch(input, init);
};
