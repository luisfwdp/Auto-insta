import { describe, expect, it } from "vitest";
import { redisOptionsFromUrl } from "@/lib/queue/client";

describe("redisOptionsFromUrl", () => {
  it("parses a secure Redis URL without Node's legacy url.parse", () => {
    expect(redisOptionsFromUrl("rediss://default:p%40ss@example.upstash.io:6380/2?family=6")).toEqual({
      host: "example.upstash.io",
      port: 6380,
      username: "default",
      password: "p@ss",
      db: 2,
      family: 6,
      tls: { servername: "example.upstash.io" },
      maxRetriesPerRequest: null,
    });
  });

  it("uses the same TLS settings with the Valkey provider scheme", () => {
    const uri = "://default:p%40ss@example.aivencloud.com:6380/1";
    expect(redisOptionsFromUrl(`valkeys${uri}`)).toEqual(redisOptionsFromUrl(`rediss${uri}`));
  });

  it("uses TLS for IP addresses and leaves SNI unset", () => {
    expect(redisOptionsFromUrl("rediss://127.0.0.1")).toMatchObject({ host: "127.0.0.1", tls: {} });
    const ipv6 = redisOptionsFromUrl("valkeys://[::1]:6380/1");
    expect(ipv6).toMatchObject({ host: "::1", port: 6380, db: 1 });
    expect(ipv6.tls).toEqual({});
  });

  it("uses safe defaults and rejects unrelated protocols", () => {
    expect(redisOptionsFromUrl("redis://localhost")).toMatchObject({
      host: "localhost",
      port: 6379,
      maxRetriesPerRequest: null,
    });
    expect(() => redisOptionsFromUrl("https://example.com")).toThrow(
      "REDIS_URL must use redis://, rediss:// or valkeys://"
    );
  });
});
