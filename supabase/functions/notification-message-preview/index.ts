import { verifyMessagePreviewCapability } from "../_shared/notification-message-preview-capability.ts";

const headers = {
  "Cache-Control": "private, no-store",
  "Content-Type": "application/json",
  "X-Content-Type-Options": "nosniff",
};
const empty = (status: number) => new Response(null, { status, headers });

async function readRequest(request: Request) {
  const reader = request.body?.getReader();
  if (!reader || Number(request.headers.get("Content-Length")) > 1024) {
    return null;
  }
  const bytes = new Uint8Array(1024);
  let length = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (length + value.length > bytes.length) {
        await reader.cancel();
        return null;
      }
      bytes.set(value, length);
      length += value.length;
    }
    const body = JSON.parse(
      new TextDecoder().decode(bytes.subarray(0, length)),
    );
    if (
      typeof body?.eventId !== "string" ||
      typeof body.installationKey !== "string" || typeof body.token !== "string"
    ) return null;
    return body as { eventId: string; installationKey: string; token: string };
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}

export async function handleMessagePreview(
  request: Request,
  fetcher: typeof fetch = fetch,
) {
  if (request.method !== "POST") return empty(405);
  if (
    request.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase() !==
      "application/json"
  ) return empty(415);
  const body = await readRequest(request);
  if (!body) return empty(400);
  try {
    const binding = await verifyMessagePreviewCapability(
      body.token,
      body.eventId,
      body.installationKey,
    );
    if (!binding) return empty(403);
    const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!key) return empty(503);
    const result = await fetcher(
      "https://" + binding.projectRef +
        ".supabase.co/rest/v1/rpc/get_ios_notification_message_text_v1",
      {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(5000),
        headers: {
          apikey: key,
          Authorization: "Bearer " + key,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          target_recipient: binding.recipientId,
          target_installation_id: binding.installationId,
          target_installation_key: binding.installationKey,
          target_event_id: binding.eventId,
          for_expansion: true,
        }),
      },
    );
    if (!result.ok) return empty(503);
    const text = await result.json();
    if (typeof text !== "string" || !text.trim()) return empty(403);
    return Response.json({ body: text }, { headers });
  } catch {
    return empty(503);
  }
}

if (import.meta.main) Deno.serve((request) => handleMessagePreview(request));
