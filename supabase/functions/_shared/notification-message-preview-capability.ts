interface PreviewBinding {
  projectRef: string;
  recipientId: string;
  installationId: string;
  installationKey: string;
  eventId: string;
}

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const lifetime = 7 * 24 * 60 * 60;
const utf8 = new TextEncoder();

export function previewProjectRef() {
  return /^https:\/\/([a-z0-9]{20})\.supabase\.co\/?$/.exec(
    Deno.env.get("SUPABASE_URL") ?? "",
  )?.[1];
}

async function signingKey() {
  const secret = Deno.env.get("IOS_MESSAGE_PREVIEW_HMAC_KEY") ?? "";
  if (!/^[a-f0-9]{64}$/i.test(secret)) return null;
  const bytes = Uint8Array.from(
    secret.match(/../g)!,
    (pair) => parseInt(pair, 16),
  );
  return await crypto.subtle.importKey(
    "raw",
    bytes,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  );
}

function signingInput(binding: PreviewBinding, expiry: number) {
  return utf8.encode(
    [
      "ios-message-preview-v1",
      binding.projectRef,
      binding.recipientId,
      binding.installationId,
      binding.installationKey,
      binding.eventId,
      String(expiry),
    ].join("|").toLowerCase(),
  );
}

export async function issueMessagePreviewCapability(
  binding: PreviewBinding,
): Promise<string | null> {
  if (
    binding.projectRef !== previewProjectRef() ||
    !/^[a-z0-9]{20}$/.test(binding.projectRef) ||
    ![
      binding.recipientId,
      binding.installationId,
      binding.installationKey,
      binding.eventId,
    ].every((id) => uuid.test(id))
  ) return null;
  const key = await signingKey();
  if (!key) return null;
  const expiry = Math.floor(Date.now() / 1000) + lifetime;
  const signature = new Uint8Array(
    await crypto.subtle.sign("HMAC", key, signingInput(binding, expiry)),
  );
  const hex = Array.from(
    signature,
    (byte) => byte.toString(16).padStart(2, "0"),
  ).join("");
  return ["v1", binding.recipientId, binding.installationId, expiry, hex].join(
    ".",
  );
}

export async function verifyMessagePreviewCapability(
  token: string,
  eventId: string,
  installationKey: string,
) {
  if (
    token.length > 175 || !uuid.test(eventId) || !uuid.test(installationKey)
  ) return null;
  const parts = token.split(".");
  if (parts.length !== 5) return null;
  const [version, recipientId, installationId, timestamp, signature] = parts;
  if (
    version !== "v1" || !uuid.test(recipientId) || !uuid.test(installationId) ||
    !/^\d{10}$/.test(timestamp) || !/^[0-9a-f]{64}$/.test(signature)
  ) return null;
  const expiry = Number(timestamp), now = Math.floor(Date.now() / 1000);
  const projectRef = previewProjectRef();
  if (!projectRef || expiry <= now || expiry > now + lifetime) return null;
  const key = await signingKey();
  if (!key) return null;
  const binding = {
    projectRef,
    recipientId,
    installationId,
    installationKey,
    eventId,
  };
  const bytes = Uint8Array.from(
    signature.match(/../g)!,
    (pair) => parseInt(pair, 16),
  );
  return await crypto.subtle.verify(
      "HMAC",
      key,
      bytes,
      signingInput(binding, expiry),
    )
    ? binding
    : null;
}
