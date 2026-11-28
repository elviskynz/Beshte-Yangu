const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const catalog = new Map<string, number>([
  ["Thika Bites|Chicken and chips", 450],
  ["Thika Bites|Beef burger", 380],
  ["Thika Bites|Pilau beef", 300],
  ["Thika Bites|Chapati and beans", 150],
  ["Mama Mboga Fresh|Tomatoes, 1 kg", 120],
  ["Mama Mboga Fresh|Onions, 1 kg", 130],
  ["Mama Mboga Fresh|Sukuma wiki bunch", 30],
  ["Mama Mboga Fresh|Milk, 500 ml", 100],
  ["Mama Mboga Fresh|Eggs, tray of 30", 480],
  ["Blue Cross Pharmacy|Paracetamol, 20 tablets", 90],
  ["Blue Cross Pharmacy|Hand sanitizer", 150],
  ["Blue Cross Pharmacy|Bandage roll", 80],
  ["Blue Cross Pharmacy|Vitamin C, 30 tablets", 250],
  ["Send a parcel|Small parcel (envelope)", 150],
  ["Send a parcel|Medium parcel (box)", 250],
  ["Send a parcel|Large parcel (bag)", 400],
]);

type Point = { latitude: number; longitude: number };
type OrderInput = {
  customer_name: string;
  phone: string;
  service_type: string;
  pickup_address: string;
  destination: string;
  details: string;
  preferred_time: string;
  items: Array<{ name: string; shop: string; quantity: number; unit_price: number }>;
  subtotal: number;
  payment_method: string;
};

class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function text(value: unknown, field: string, maximum = 500): string {
  if (typeof value !== "string" || value.trim().length === 0 || value.trim().length > maximum) {
    throw new HttpError(400, `Invalid ${field}.`);
  }
  return value.trim();
}

function point(value: unknown, field: string): Point {
  if (!isRecord(value)) throw new HttpError(400, `Choose a valid ${field} pin.`);
  const latitude = value.latitude;
  const longitude = value.longitude;
  if (
    typeof latitude !== "number" || !Number.isFinite(latitude) || latitude < -90 || latitude > 90 ||
    typeof longitude !== "number" || !Number.isFinite(longitude) || longitude < -180 || longitude > 180
  ) {
    throw new HttpError(400, `Choose a valid ${field} pin.`);
  }
  return { latitude, longitude };
}

async function authenticate(request: Request): Promise<string> {
  const authorization = request.headers.get("Authorization");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_PUBLISHABLE_KEY");
  const projectUrl = Deno.env.get("SUPABASE_URL");
  if (!anonKey || !projectUrl) throw new HttpError(500, "Supabase authentication is not configured.");
  if (!authorization || !authorization.startsWith("Bearer ")) {
    throw new HttpError(401, "Please sign in before requesting delivery pricing.");
  }
  const response = await fetch(`${projectUrl}/auth/v1/user`, {
    headers: { apikey: anonKey, Authorization: authorization },
  });
  if (!response.ok) throw new HttpError(401, "Your session is invalid or has expired. Sign in and try again.");
  const user: unknown = await response.json();
  if (!isRecord(user) || typeof user.id !== "string") {
    throw new HttpError(401, "Your session is invalid or has expired. Sign in and try again.");
  }
  return user.id;
}

async function calculateQuote(pickup: Point, destination: Point) {
  const apiKey = Deno.env.get("ORS_API_KEY");
  if (!apiKey) throw new HttpError(500, "Route pricing is not configured.");

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  let response: Response;
  try {
    response = await fetch("https://api.heigit.org/openrouteservice/v2/directions/driving-car", {
      method: "POST",
      headers: { Authorization: apiKey, "Content-Type": "application/json" },
      body: JSON.stringify({
        coordinates: [
          [pickup.longitude, pickup.latitude],
          [destination.longitude, destination.latitude],
        ],
      }),
      signal: controller.signal,
    });
  } catch (error) {
    console.error("OpenRouteService request failed:", error);
    throw new HttpError(502, "Could not calculate the road route. Check the pins and try again.");
  } finally {
    clearTimeout(timeout);
  }

  if (!response.ok) {
    console.error("OpenRouteService returned HTTP", response.status);
    throw new HttpError(502, "Could not calculate the road route. Check the pins and try again.");
  }
  const route: unknown = await response.json();
  let meters: unknown;
  if (isRecord(route) && Array.isArray(route.routes) && isRecord(route.routes[0])) {
    const summary = route.routes[0].summary;
    if (!isRecord(summary)) throw new HttpError(502, "No road route was found between those pins.");
    meters = summary.distance;
  } else if (isRecord(route) && Array.isArray(route.features) && isRecord(route.features[0])) {
    const properties = route.features[0].properties;
    if (!isRecord(properties) || !isRecord(properties.summary)) {
      throw new HttpError(502, "No road route was found between those pins.");
    }
    meters = properties.summary.distance;
  } else {
    throw new HttpError(502, "No road route was found between those pins.");
  }
  if (typeof meters !== "number" || !Number.isFinite(meters) || meters <= 0) {
    throw new HttpError(502, "No road route was found between those pins.");
  }
  const preciseKm = meters / 1000;
  return {
    distanceKm: Math.round(preciseKm * 100) / 100,
    deliveryFee: Math.round(preciseKm * 30),
  };
}

function validateOrder(value: unknown): OrderInput {
  if (!isRecord(value)) throw new HttpError(400, "Order details are missing.");
  if (!Array.isArray(value.items) || value.items.length > 20) {
    throw new HttpError(400, "Invalid order items.");
  }
  const items = value.items.map((entry) => {
    if (!isRecord(entry)) throw new HttpError(400, "Invalid order item.");
    const name = text(entry.name, "item name", 120);
    const shop = text(entry.shop, "shop name", 120);
    const quantity = entry.quantity;
    const unitPrice = catalog.get(`${shop}|${name}`);
    if (
      typeof quantity !== "number" || !Number.isInteger(quantity) || quantity < 1 || quantity > 99 ||
      unitPrice === undefined || entry.unit_price !== unitPrice
    ) {
      throw new HttpError(400, "An item or item price has changed. Refresh the page and try again.");
    }
    return { name, shop, quantity, unit_price: unitPrice };
  });
  const subtotal = items.reduce((sum, item) => sum + item.quantity * item.unit_price, 0);
  if (value.subtotal !== subtotal || !Number.isSafeInteger(subtotal)) {
    throw new HttpError(400, "The order subtotal is invalid. Refresh the page and try again.");
  }
  const phone = text(value.phone, "phone number", 20);
  if (!/^(0|\+?254)[17]\d{8}$/.test(phone)) throw new HttpError(400, "Enter a valid Kenyan phone number.");
  return {
    customer_name: text(value.customer_name, "customer name", 120),
    phone,
    service_type: text(value.service_type, "service type", 100),
    pickup_address: text(value.pickup_address, "pickup address", 1000),
    destination: text(value.destination, "destination", 1000),
    details: typeof value.details === "string" ? value.details.slice(0, 2000) : "",
    preferred_time: typeof value.preferred_time === "string" ? value.preferred_time.slice(0, 100) : "",
    items,
    subtotal,
    payment_method: text(value.payment_method, "payment method", 100),
  };
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return jsonResponse({ error: "Method not allowed." }, 405);

  try {
    const customerId = await authenticate(request);
    let payload: unknown;
    try {
      payload = await request.json();
    } catch {
      throw new HttpError(400, "Invalid request body.");
    }
    if (!isRecord(payload)) throw new HttpError(400, "Invalid request body.");
    const action = payload.action;
    if (action !== "quote" && action !== "create-order") {
      throw new HttpError(400, "Unsupported pricing request.");
    }

    const manualQuote = payload.manual_quote === true;
    const order = action === "create-order" ? validateOrder(payload.order) : null;
    if (manualQuote && action !== "create-order") {
      throw new HttpError(400, "Manual quotes are only valid when creating an order.");
    }
    if (manualQuote && order?.payment_method !== "Quote required") {
      throw new HttpError(400, "Custom requests must be marked for manual quoting.");
    }
    if (!manualQuote && order?.payment_method === "Quote required") {
      throw new HttpError(400, "Standard orders must select a payment method.");
    }
    if (order && !manualQuote && order.service_type !== "shop_order") {
      throw new HttpError(400, "Invalid standard order type.");
    }
    if (order && !manualQuote && order.items.length === 0) {
      throw new HttpError(400, "Add at least one catalog item to the order.");
    }
    if (
      order && manualQuote &&
      order.service_type !== "Custom pickup" &&
      order.service_type !== "Shop order + custom pickup"
    ) {
      throw new HttpError(400, "Invalid custom request type.");
    }
    if (order && !["M-Pesa on delivery", "Cash on delivery", "M-Pesa now (STK push)", "Quote required"].includes(order.payment_method)) {
      throw new HttpError(400, "Choose a valid payment method.");
    }

    let quote: { distanceKm: number; deliveryFee: number } | null = null;
    if (!manualQuote) {
      quote = await calculateQuote(point(payload.pickup, "pickup"), point(payload.destination, "destination"));
    }
    if (action === "quote") {
      if (!quote) throw new HttpError(400, "A standard route is required for a quote.");
      return jsonResponse({ distance_km: quote.distanceKm, delivery_fee: quote.deliveryFee });
    }

    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const projectUrl = Deno.env.get("SUPABASE_URL");
    if (!serviceRoleKey || !projectUrl || !order) {
      throw new HttpError(500, "Order creation is not configured.");
    }
    const deliveryFee = quote?.deliveryFee ?? 0;
    const insertResponse = await fetch(`${projectUrl}/rest/v1/delivery_orders?select=id,status,rider_id,delivered_at,total,delivery_fee,distance_km,payment_method`, {
      method: "POST",
      headers: {
        apikey: serviceRoleKey,
        Authorization: `Bearer ${serviceRoleKey}`,
        "Content-Type": "application/json",
        Prefer: "return=representation",
      },
      body: JSON.stringify({
        customer_id: customerId,
        customer_name: order.customer_name,
        phone: order.phone,
        service_type: order.service_type,
        pickup_address: order.pickup_address,
        destination: order.destination,
        details: order.details,
        preferred_time: order.preferred_time,
        items: order.items,
        subtotal: order.subtotal,
        delivery_fee: deliveryFee,
        distance_km: quote?.distanceKm ?? null,
        total: manualQuote ? 0 : order.subtotal + deliveryFee,
        payment_method: manualQuote ? "Quote required" : order.payment_method,
        status: "pending",
        rider_id: null,
      }),
    });
    if (!insertResponse.ok) {
      console.error("Order insert failed with HTTP", insertResponse.status, await insertResponse.text());
      throw new HttpError(500, "Could not save your order. Please try again.");
    }
    const rows: unknown = await insertResponse.json();
    if (!Array.isArray(rows) || !isRecord(rows[0])) {
      throw new HttpError(500, "Order service did not return the saved order.");
    }
    return jsonResponse({ order: rows[0] }, 201);
  } catch (error) {
    const status = error instanceof HttpError ? error.status : 500;
    if (!(error instanceof HttpError)) console.error("Delivery-pricing function failed:", error);
    return jsonResponse({
      error: error instanceof Error ? error.message : "Could not complete the request.",
    }, status);
  }
});
