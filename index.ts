type JsonRecord = Record<string, unknown>;

const encoder = new TextEncoder();

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function jsonResponse(body: JsonRecord, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function base64Url(value: string | Uint8Array): string {
  const bytes = typeof value === "string" ? encoder.encode(value) : value;
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

function constantTimeEqual(left: string, right: string): boolean {
  const leftBytes = encoder.encode(left);
  const rightBytes = encoder.encode(right);
  if (leftBytes.length !== rightBytes.length) return false;
  let difference = 0;
  for (let index = 0; index < leftBytes.length; index++) {
    difference |= leftBytes[index] ^ rightBytes[index];
  }
  return difference === 0;
}

async function createGoogleAccessToken(serviceAccount: JsonRecord): Promise<string> {
  const clientEmail = serviceAccount.client_email;
  const privateKeyPem = serviceAccount.private_key;
  const tokenUri = typeof serviceAccount.token_uri === "string"
    ? serviceAccount.token_uri
    : "https://oauth2.googleapis.com/token";
  if (typeof clientEmail !== "string" || typeof privateKeyPem !== "string") {
    throw new Error("Firebase service-account JSON is missing its email or private key.");
  }

  const privateKeyBytes = Uint8Array.from(
    atob(privateKeyPem.replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s/g, "")),
    (character) => character.charCodeAt(0),
  );
  const key = await crypto.subtle.importKey(
    "pkcs8",
    privateKeyBytes,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const now = Math.floor(Date.now() / 1000);
  const unsignedToken = `${base64Url(JSON.stringify({ alg: "RS256", typ: "JWT" }))}.${base64Url(JSON.stringify({
    iss: clientEmail,
    scope: "https://www.googleapis.com/auth/firebase.messaging",
    aud: tokenUri,
    iat: now,
    exp: now + 3600,
  }))}`;
  const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, encoder.encode(unsignedToken));
  const assertion = `${unsignedToken}.${base64Url(new Uint8Array(signature))}`;
  const response = await fetch(tokenUri, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion,
    }),
  });
  if (!response.ok) {
    console.error("Google OAuth token request failed with HTTP", response.status, await response.text());
    throw new Error("Could not authenticate with Firebase.");
  }
  const result: unknown = await response.json();
  if (!isRecord(result) || typeof result.access_token !== "string") {
    throw new Error("Firebase did not return an access token.");
  }
  return result.access_token;
}

async function loadActiveRiderTokens(projectUrl: string, serviceRoleKey: string): Promise<string[]> {
  const headers = { apikey: serviceRoleKey, Authorization: `Bearer ${serviceRoleKey}` };
  const profilesResponse = await fetch(
    `${projectUrl}/rest/v1/rider_profiles?select=user_id&is_active=eq.true`,
    { headers },
  );
  if (!profilesResponse.ok) {
    console.error("Could not load active riders:", profilesResponse.status, await profilesResponse.text());
    throw new Error("Could not load active riders.");
  }
  const profiles: unknown = await profilesResponse.json();
  if (!Array.isArray(profiles)) throw new Error("Active rider lookup returned an invalid response.");
  const riderIds: string[] = [];
  for (const profile of profiles) {
    if (isRecord(profile) && typeof profile.user_id === "string") riderIds.push(profile.user_id);
  }
  if (riderIds.length === 0) return [];

  const subscriptionsUrl = new URL(`${projectUrl}/rest/v1/rider_push_subscriptions`);
  subscriptionsUrl.searchParams.set("select", "fcm_token");
  subscriptionsUrl.searchParams.set("rider_id", `in.(${riderIds.join(",")})`);
  const subscriptionsResponse = await fetch(subscriptionsUrl, { headers });
  if (!subscriptionsResponse.ok) {
    console.error("Could not load rider push subscriptions:", subscriptionsResponse.status, await subscriptionsResponse.text());
    throw new Error("Could not load rider push subscriptions.");
  }
  const subscriptions: unknown = await subscriptionsResponse.json();
  if (!Array.isArray(subscriptions)) throw new Error("Push subscription lookup returned an invalid response.");
  const tokens: string[] = [];
  for (const subscription of subscriptions) {
    if (isRecord(subscription) && typeof subscription.fcm_token === "string") {
      tokens.push(subscription.fcm_token);
    }
  }
  return tokens;
}

async function deletePushToken(projectUrl: string, serviceRoleKey: string, token: string): Promise<void> {
  const url = new URL(`${projectUrl}/rest/v1/rider_push_subscriptions`);
  url.searchParams.set("fcm_token", `eq.${token}`);
  const response = await fetch(url, {
    method: "DELETE",
    headers: { apikey: serviceRoleKey, Authorization: `Bearer ${serviceRoleKey}` },
  });
  if (!response.ok) {
    console.error("Could not remove expired rider push token:", response.status);
  }
}

async function sendOrderNotification(
  token: string,
  accessToken: string,
  projectId: string,
  orderId: string,
): Promise<boolean> {
  const response = await fetch(
    `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/messages:send`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        message: {
          token,
          data: {
            title: "New delivery order",
            body: `Order #${orderId} is waiting. Open the rider portal to review and accept it.`,
            order_id: orderId,
            url: "./rider.html",
          },
          webpush: { headers: { Urgency: "high" } },
        },
      }),
    },
  );
  if (response.ok) return true;

  const errorBody: unknown = await response.json().catch(() => null);
  const details = isRecord(errorBody) && isRecord(errorBody.error) && Array.isArray(errorBody.error.details)
    ? errorBody.error.details
    : [];
  const isUnregistered = details.some((detail) =>
    isRecord(detail) && detail.errorCode === "UNREGISTERED"
  );
  if (isUnregistered) {
    const projectUrl = Deno.env.get("SUPABASE_URL");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (projectUrl && serviceRoleKey) await deletePushToken(projectUrl, serviceRoleKey, token);
  }
  console.error("Firebase push send failed with HTTP", response.status, isUnregistered ? "UNREGISTERED" : "");
  return false;
}

Deno.serve(async (request: Request) => {
  if (request.method !== "POST") return jsonResponse({ error: "Method not allowed." }, 405);

  const expectedSecret = Deno.env.get("ORDER_PUSH_WEBHOOK_SECRET");
  if (!expectedSecret) {
    console.error("ORDER_PUSH_WEBHOOK_SECRET is not configured.");
    return jsonResponse({ error: "Push webhook is not configured." }, 500);
  }
  const providedSecret = request.headers.get("x-order-push-secret") ?? "";
  if (!constantTimeEqual(providedSecret, expectedSecret)) {
    return jsonResponse({ error: "Unauthorized." }, 401);
  }

  try {
    const payload: unknown = await request.json();
    if (!isRecord(payload) || payload.type !== "INSERT" || payload.table !== "delivery_orders" || payload.schema !== "public" || !isRecord(payload.record)) {
      return jsonResponse({ error: "Expected a delivery order insert event." }, 400);
    }
    const order = payload.record;
    if (order.status !== "pending" || order.rider_id !== null) {
      return jsonResponse({ skipped: true, reason: "Order is not pending and unassigned." });
    }
    const orderId = order.id;
    if (typeof orderId !== "string" || !orderId) {
      return jsonResponse({ error: "Order event is missing its ID." }, 400);
    }

    const projectUrl = Deno.env.get("SUPABASE_URL");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const serviceAccountJson = Deno.env.get("FIREBASE_SERVICE_ACCOUNT_JSON");
    if (!projectUrl || !serviceRoleKey || !serviceAccountJson) {
      console.error("Supabase or Firebase push secrets are not configured.");
      return jsonResponse({ error: "Push sender is not configured." }, 500);
    }
    const serviceAccount: unknown = JSON.parse(serviceAccountJson);
    if (!isRecord(serviceAccount) || typeof serviceAccount.project_id !== "string") {
      return jsonResponse({ error: "Firebase service-account configuration is invalid." }, 500);
    }
    const projectId = serviceAccount.project_id;
    const tokens = await loadActiveRiderTokens(projectUrl, serviceRoleKey);
    if (tokens.length === 0) {
      console.warn("No active rider devices have enabled notifications.");
      return jsonResponse({ sent: 0, reason: "No active rider devices are registered." });
    }

    const accessToken = await createGoogleAccessToken(serviceAccount);
    const results = await Promise.all(tokens.map((token) =>
      sendOrderNotification(token, accessToken, projectId, orderId)
    ));
    const sent = results.filter(Boolean).length;
    if (sent !== tokens.length) {
      return jsonResponse({ sent, failed: tokens.length - sent }, 502);
    }
    return jsonResponse({ sent });
  } catch (error) {
    console.error("New-order push notification failed:", error);
    return jsonResponse({ error: "Could not send the new-order notification." }, 500);
  }
});
