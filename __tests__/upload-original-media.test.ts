import { afterEach, describe, expect, it, vi } from "vitest";
import { uploadOriginalMedia } from "@/components/publishing/upload-original-media";

const success = (data: unknown = null) => Response.json({ success: true, data });
const file = (index: number) => new File([new Uint8Array([0, 1, 2, index])], `video-${index}.mp4`, { type: "video/mp4" });

describe("original media upload", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("overlaps up to three original transfers while issuing upload reservations in order", async () => {
    const files = Array.from({ length: 8 }, (_, index) => file(index));
    const prepared: string[] = [];
    const confirmed: string[] = [];
    const putCalls: Array<() => void> = [];
    let active = 0;
    let peak = 0;

    vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
      if (init.method === "POST") {
        const { filename, mimeType, byteSize } = JSON.parse(init.body as string);
        const index = prepared.length;
        expect({ filename, mimeType, byteSize }).toEqual({
          filename: files[index].name, mimeType: files[index].type, byteSize: files[index].size,
        });
        prepared.push(filename);
        return success({ asset: { id: filename }, signedUpload: { uploadUrl: `https://storage.example.test/${index}` } });
      }
      if (init.method === "PUT") {
        const index = Number(url.split("/").at(-1));
        expect(init.body).toBe(files[index]);
        expect(init.headers).toEqual({ "Content-Type": files[index].type, "x-upsert": "false" });
        active++;
        peak = Math.max(peak, active);
        await new Promise<void>(resolve => putCalls.push(resolve));
        active--;
        return new Response(null, { status: 200 });
      }
      confirmed.push(JSON.parse(init.body as string).id);
      return success();
    }));

    const report = vi.fn();
    const pending = uploadOriginalMedia(files, report);
    await vi.waitFor(() => expect(putCalls).toHaveLength(3));
    // Let a later file finish first; the next upload can start without waiting for the first file.
    putCalls[2]();
    await vi.waitFor(() => expect(putCalls).toHaveLength(4));
    expect(confirmed).toEqual([files[2].name]);
    putCalls[0]();
    putCalls[1]();
    for (let index = 3; index < files.length; index++) {
      await vi.waitFor(() => expect(putCalls.length).toBeGreaterThan(index));
      putCalls[index]();
    }
    expect(await pending).toBe(files.length);
    expect(peak).toBe(3);
    expect(prepared).toEqual(files.map(item => item.name));
    expect(confirmed).toHaveLength(files.length);
    expect(report).toHaveBeenCalledWith(2, "ready");
  });

  it("defers a quota reservation once and never replays a failed PUT", async () => {
    const files = [file(0), file(1), file(2)];
    const attempts = new Map<string, number>();
    const puts: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
      if (init.method === "POST") {
        const { filename } = JSON.parse(init.body as string);
        const attempt = (attempts.get(filename) ?? 0) + 1;
        attempts.set(filename, attempt);
        if (filename === files[1].name && attempt === 1)
          return Response.json({ success: false, code: "COMMERCIAL_STORAGE_LIMIT" }, { status: 409 });
        return success({ asset: { id: filename }, signedUpload: { uploadUrl: filename } });
      }
      if (init.method === "PUT") {
        puts.push(url);
        return new Response(null, { status: url === files[2].name ? 500 : 200 });
      }
      return success();
    }));
    const report = vi.fn();
    expect(await uploadOriginalMedia(files, report)).toBe(2);
    expect(attempts.get(files[1].name)).toBe(2);
    expect(report).toHaveBeenCalledWith(1, "waiting");
    expect(puts).toEqual([files[0].name, files[2].name, files[1].name]);
    expect(report).toHaveBeenCalledWith(2, "failed", expect.any(Error));
  });
});
