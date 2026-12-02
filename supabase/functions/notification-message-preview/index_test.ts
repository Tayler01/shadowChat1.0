import assert from "node:assert/strict";
import {
  issueMessagePreviewCapability,
  verifyMessagePreviewCapability,
} from "../_shared/notification-message-preview-capability.ts";
import { handleMessagePreview } from "./index.ts";

const binding = {
  projectRef: "abcdefghijklmnopqrst",
  recipientId: "11111111-1111-4111-8111-111111111111",
  installationId: "22222222-2222-4222-8222-222222222222",
  installationKey: "33333333-3333-4333-8333-333333333333",
  eventId: "44444444-4444-4444-8444-444444444444",
};
function request(input: object) {
  return new Request("https://preview.invalid", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
}

Deno.test("expansion returns the entire authorized message and binds each request to the installation and event", async () => {
  const env = {
    SUPABASE_URL: "https://" + binding.projectRef + ".supabase.co",
    IOS_MESSAGE_PREVIEW_HMAC_KEY: "ab".repeat(32),
    SUPABASE_SERVICE_ROLE_KEY: "qa-service-only",
  };
  const previous = Object.fromEntries(
    Object.keys(env).map((name) => [name, Deno.env.get(name)]),
  );
  try {
    for (const [k, v] of Object.entries(env)) Deno.env.set(k, v);
    const token = await issueMessagePreviewCapability(binding);
    assert.ok(token);
    const input = {
      token,
      installationKey: binding.installationKey,
      eventId: binding.eventId,
    };
    const text = "A message ðŸ’¬\n".repeat(650) + "End of the message.";
    let calls = 0;
    const rpc: typeof fetch = async (url, opts) => {
      calls++;
      assert.equal(
        String(url),
        env.SUPABASE_URL + "/rest/v1/rpc/get_ios_notification_message_text_v1",
      );
      assert.deepEqual(JSON.parse(String(opts?.body)), {
        target_recipient: binding.recipientId,
        target_installation_id: binding.installationId,
        target_installation_key: binding.installationKey,
        target_event_id: binding.eventId,
        for_expansion: true,
      });
      return Response.json(text);
    };
    const success = await handleMessagePreview(request(input), rpc);
    assert.equal(success.status, 200);
    assert.equal((await success.json()).body, text);
    assert.match(success.headers.get("cache-control")!, /no-store/);
    for (
      const change of [
        { eventId: binding.recipientId },
        { installationKey: binding.installationId },
        { token: token.replace(binding.recipientId, binding.installationId) },
        { token: token.slice(0, -1) },
      ]
    ) {
      assert.equal(
        (await handleMessagePreview(request({ ...input, ...change }), rpc))
          .status,
        403,
      );
    }
    assert.equal(calls, 1);
    const denied = await handleMessagePreview(
      request(input),
      async () => Response.json(null),
    );
    assert.equal(denied.status, 403);
    assert.equal(await denied.text(), "");
    assert.equal(
      (await handleMessagePreview(
        request(input),
        async () => new Response(null, { status: 500 }),
      )).status,
      503,
    );
    assert.equal(
      (await handleMessagePreview(
        request({ ...input, token: "a".repeat(2000) }),
        rpc,
      )).status,
      400,
    );
    const now = Date.now;
    try {
      Date.now = () => now() + 7 * 24 * 60 * 60 * 1000 + 1000;
      assert.equal(
        await verifyMessagePreviewCapability(
          token,
          binding.eventId,
          binding.installationKey,
        ),
        null,
      );
    } finally {
      Date.now = now;
    }
    Deno.env.set("SUPABASE_URL", "https://anotherprojectabcdef.supabase.co");
    assert.equal(
      await verifyMessagePreviewCapability(
        token,
        binding.eventId,
        binding.installationKey,
      ),
      null,
    );
    Deno.env.set("SUPABASE_URL", env.SUPABASE_URL);
    Deno.env.delete("IOS_MESSAGE_PREVIEW_HMAC_KEY");
    assert.equal(await issueMessagePreviewCapability(binding), null);
  } finally {
    for (const [k, v] of Object.entries(previous)) {
      if (v === undefined) Deno.env.delete(k);
      else Deno.env.set(k, v);
    }
  }
});
