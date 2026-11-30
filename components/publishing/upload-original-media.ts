import { PublishingRequestError, publishingRequest } from "./use-publishing";

const MAX_PARALLEL_UPLOADS = 3;
const MEDIA_API = "/api/publishing/media";

type Report = (index: number, state: "waiting" | "uploading" | "verifying" | "ready" | "failed", error?: unknown) => void;

export async function uploadOriginalMedia(files: readonly File[], report: Report) {
  let next = 0;
  let completed = 0;
  let preparation = Promise.resolve();
  const deferred: number[] = [];

  async function send(index: number, allowDeferral: boolean) {
    const file = files[index];
    try {
      report(index, "uploading");
      // Preserve creation order and avoid contending for the workspace's storage ledger.
      const prepared = preparation.then(() => publishingRequest<{
        asset: { id: string };
        signedUpload: { uploadUrl: string };
      }>(MEDIA_API, {
        method: "POST",
        body: JSON.stringify({ filename: file.name, mimeType: file.type, byteSize: file.size }),
      }));
      preparation = prepared.then(() => undefined, () => undefined);

      let upload;
      try { upload = await prepared; }
      catch (error) {
        // Concurrent signed uploads may briefly hold more quota than their actual sizes.
        // This rejection happens before issuing a URL, so it is safe to retry once serially.
        if (allowDeferral && error instanceof PublishingRequestError && error.code === "COMMERCIAL_STORAGE_LIMIT") {
          deferred.push(index);
          report(index, "waiting");
          return;
        }
        throw error;
      }

      const response = await fetch(upload.signedUpload.uploadUrl, {
        method: "PUT",
        headers: { "Content-Type": file.type, "x-upsert": "false" },
        body: file,
      });
      if (!response.ok) throw new Error();
      report(index, "verifying");
      await publishingRequest(MEDIA_API, { method: "PATCH", body: JSON.stringify({ id: upload.asset.id }) });
      report(index, "ready");
      completed++;
    } catch (error) {
      report(index, "failed", error);
    }
  }

  await Promise.all(Array.from({ length: Math.min(MAX_PARALLEL_UPLOADS, files.length) }, async () => {
    while (next < files.length) {
      const index = next++;
      await send(index, true);
    }
  }));
  for (const index of deferred) await send(index, false);
  return completed;
}
