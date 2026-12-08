// Veyra dealer platform — Cloudflare Worker (module format, no dependencies).
// Bindings: DB (D1), MEDIA (Workers KV namespace "veyera-media"; R2 is not enabled on
// this account, so photo bytes live in KV and are served through /img/).
// Serves: /preview/veyera/api/*, /preview/veyera/img/*, and HTML with Open Graph
// tags for /preview/veyera/car/* and /preview/veyera/dealer/*.

const PREFIX = "/preview/veyera";
// The dealer platform is served at the root of its own host; the same Worker also
// serves the older preview path so both keep working.
const APP_HOST = "veyera.aiblogger.us.ci";
const APP_ORIGIN_PATH = "/preview/veyera-app";
function siteBase(url) {
  return url.hostname === APP_HOST ? "" : PREFIX;
}
const ORIGIN = "https://website-factory.aiblogger.us.ci";
// Bumped on every deploy so the edge shell cache never serves a stale bundle.
const SHELL_VERSION = "CNtI9zcS";
function shellUrl(base) {
  return ORIGIN + (base ? PREFIX : APP_ORIGIN_PATH) + "/index.html?v=" + SHELL_VERSION;
}
const SHELL_URL = shellUrl(PREFIX);
const SESSION_COOKIE = "veyera_session";
const SESSION_DAYS = 30;
const MAX_IMAGES = 5;
const MAX_IMAGE_BYTES = 6 * 1024 * 1024;
const PBKDF2_ITERATIONS = 100000;

/* ------------------------------- utilities ------------------------------- */

const enc = new TextEncoder();

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      ...headers,
    },
  });
}

const fail = (status, code, message) => json({ error: code, message }, status);

function b64(bytes) {
  let s = "";
  const arr = new Uint8Array(bytes);
  for (let i = 0; i < arr.length; i++) s += String.fromCharCode(arr[i]);
  return btoa(s);
}

function b64url(bytes) {
  return b64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromB64url(str) {
  const s = str.replace(/-/g, "+").replace(/_/g, "/");
  const pad = s.length % 4 ? "=".repeat(4 - (s.length % 4)) : "";
  const bin = atob(s + pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function randomId(bytes = 12) {
  return b64url(crypto.getRandomValues(new Uint8Array(bytes)));
}

async function sha256Hex(text) {
  const digest = await crypto.subtle.digest("SHA-256", enc.encode(text));
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function hashPassword(password, saltB64) {
  const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, [
    "deriveBits",
  ]);
  const bits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      salt: fromB64url(saltB64),
      iterations: PBKDF2_ITERATIONS,
      hash: "SHA-256",
    },
    key,
    256,
  );
  return b64(new Uint8Array(bits));
}

function constantTimeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  let diff = a.length ^ b.length;
  const n = Math.max(a.length, b.length);
  for (let i = 0; i < n; i++) {
    diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  }
  return diff === 0;
}

function cookieFrom(request, name) {
  const raw = request.headers.get("cookie") || "";
  for (const part of raw.split(";")) {
    const [k, ...rest] = part.trim().split("=");
    if (k === name) return rest.join("=");
  }
  return null;
}

function sessionCookie(token, maxAge, path) {
  return `${SESSION_COOKIE}=${token}; Path=${path || "/"}; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;
}

function normalizePhone(raw) {
  const txt = String(raw || "").trim();
  if (!txt) return "";
  const digits = txt.replace(/\D/g, "");
  if (!digits) return "";
  if (txt.startsWith("+")) return "+" + digits;
  if (digits.startsWith("00")) return "+" + digits.slice(2);
  if (digits.length === 11 && digits.startsWith("0")) return "+20" + digits.slice(1);
  if (digits.length === 10) return "+1" + digits;
  if (digits.length === 11 && digits.startsWith("1")) return "+" + digits;
  if (digits.length === 12 && digits.startsWith("20")) return "+" + digits;
  return "+" + digits;
}

const clean = (v, max = 200) =>
  typeof v === "string" ? v.trim().replace(/\s+/g, " ").slice(0, max) : "";

function slugify(text) {
  const base = text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return base || "dealer";
}

const isEmail = (v) => typeof v === "string" && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.trim());

function intOrNull(v, min, max) {
  const n = typeof v === "number" ? v : parseInt(String(v ?? "").replace(/[^\d-]/g, ""), 10);
  if (!Number.isFinite(n) || n < min || n > max) return null;
  return Math.round(n);
}

function fmtMoney(value, currency) {
  const n = Number(value) || 0;
  return `${n.toLocaleString("en-US")} ${currency || "EGP"}`;
}

function fmtDistance(n, units) {
  const v = new Intl.NumberFormat("en-US").format(n || 0);
  return v + (units === "mi" ? " mi" : " km");
}

function fmtKm(value) {
  return `${(Number(value) || 0).toLocaleString("en-US")} km`;
}

function escapeHtml(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/* -------------------------------- sessions -------------------------------- */

async function currentDealer(request, env) {
  const token = cookieFrom(request, SESSION_COOKIE);
  if (!token) return null;
  const hash = await sha256Hex(token);
  const row = await env.DB.prepare(
    `SELECT d.id, d.slug, d.name, d.city, d.email, d.phone, d.whatsapp, d.currency,
            s.expires_at
       FROM sessions s JOIN dealers d ON d.id = s.dealer_id
      WHERE s.token_hash = ?`,
  )
    .bind(hash)
    .first();
  if (!row) return null;
  if (new Date(row.expires_at).getTime() < Date.now()) {
    await env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(hash).run();
    return null;
  }
  return row;
}

async function createSession(env, dealerId) {
  const token = b64url(crypto.getRandomValues(new Uint8Array(32)));
  const hash = await sha256Hex(token);
  const now = new Date();
  const expires = new Date(now.getTime() + SESSION_DAYS * 864e5);
  await env.DB.prepare(
    "INSERT INTO sessions (token_hash, dealer_id, created_at, expires_at) VALUES (?, ?, ?, ?)",
  )
    .bind(hash, dealerId, now.toISOString(), expires.toISOString())
    .run();
  return token;
}

/* -------------------------------- chat -------------------------------- */

const PHONE_RE = /(\+?\d[\d\s().-]{7,17}\d)/;

function extractPhone(text) {
  const m = String(text || "").match(PHONE_RE);
  if (!m) return "";
  const digits = m[1].replace(/[^\d]/g, "");
  if (digits.length < 8 || digits.length > 15) return "";
  return m[1].trim();
}

function parseBudget(text) {
  const t = String(text || "").toLowerCase().replace(/,/g, "");
  const m = t.match(/(\d+(?:\.\d+)?)\s*(m\b|million|مليون)/);
  if (m) return Math.round(parseFloat(m[1]) * 1000000);
  const k = t.match(/(\d+(?:\.\d+)?)\s*(k\b|thousand|alf|ألف|الف)/);
  if (k) return Math.round(parseFloat(k[1]) * 1000);
  const plain = t.match(/(\d{4,9})/);
  if (plain) return parseInt(plain[1], 10);
  return 0;
}

const AR_MAKES = {
  "تويوتا": "toyota", "هيونداي": "hyundai", "هيونداى": "hyundai", "كيا": "kia", "نيسان": "nissan",
  "هوندا": "honda", "مرسيدس": "mercedes", "بي ام": "bmw", "بي إم": "bmw", "بيجو": "peugeot",
  "رينو": "renault", "فيات": "fiat", "سكودا": "skoda", "شيفروليه": "chevrolet", "ميتسوبيشي": "mitsubishi",
  "سوزوكي": "suzuki", "فولكس": "volkswagen", "اوبل": "opel", "أوبل": "opel", "سيات": "seat",
};

function normalizeMakes(text) {
  let out = String(text || "").toLowerCase();
  for (const ar in AR_MAKES) {
    if (out.includes(ar)) out = out.split(ar).join(" " + AR_MAKES[ar] + " ");
  }
  return out;
}

function wantsOf(text) {
  const t = String(text || "").toLowerCase();
  return {
    electric: /electric|ev\b|charge|كهرب|شحن/.test(t),
    hybrid: /hybrid|هجين|هايبرد/.test(t),
    diesel: /diesel|ديزل|سولار/.test(t),
    suv: /suv|crossover|offroad|off-road|دفع رباعي|اس يو في|كروس/.test(t),
    sedan: /sedan|saloon|سيدان|صالون/.test(t),
    hatchback: /hatchback|هاتشباك/.test(t),
    pickup: /pickup|truck|بيك اب|شاحنة/.test(t),
    convertible: /convertible|cabriolet|مكشوف/.test(t),
    cheap: /cheap|budget|affordable|رخيص|اقتصادي/.test(t),
  };
}

async function askVeyra(request, env, base) {
  const host = new URL(request.url).origin;
  let body;
  try {
    body = await request.json();
  } catch {
    return fail(400, "bad_json", "Body must be JSON");
  }
  const message = clean(body.message, 500);
  if (!message) return fail(400, "empty_message", "Ask a question first");
  const pageDealer = clean(body.dealer, 60);
  const conversationId = clean(body.conversation_id, 40) || "cnv_" + randomId(10);
  const lang = clean(body.lang, 5) === "ar" ? "ar" : "en";

  // Grounding: only rows that actually exist in D1 can appear in the answer.
  const budget = parseBudget(message);
  const wants = wantsOf(message);
  const words = normalizeMakes(message)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 3)
    .slice(0, 8);

  const clauses = ["c.status = 'available'"];
  const params = [];
  if (budget) {
    clauses.push("c.price <= ?");
    params.push(budget);
  }
  if (wants.electric) clauses.push("c.fuel = 'Electric'");
  if (wants.hybrid) clauses.push("c.fuel = 'Hybrid'");
  if (wants.diesel) clauses.push("c.fuel = 'Diesel'");
  if (wants.suv) clauses.push("c.body = 'SUV'");
  if (wants.sedan) clauses.push("c.body = 'Sedan'");
  if (wants.hatchback) clauses.push("c.body = 'Hatchback'");
  if (wants.pickup) clauses.push("c.body = 'Pickup'");
  if (wants.convertible) clauses.push("c.body = 'Convertible'");

  const sql =
    `SELECT c.id, c.dealer_id, c.make, c.model, c.year, c.price, c.mileage, c.fuel, c.gearbox, c.body, c.color,
            d.name AS dealer_name, d.city AS dealer_city, d.slug AS dealer_slug, d.currency, d.units AS dealer_units
       FROM cars c JOIN dealers d ON d.id = c.dealer_id
      WHERE ${clauses.join(" AND ")}
      ORDER BY c.price ASC LIMIT 40`;
  const { results } = await env.DB.prepare(sql).bind(...params).all();
  let rows = results || [];

  const textHits = rows.filter((r) => {
    const hay = `${r.make} ${r.model} ${r.body} ${r.fuel} ${r.color}`.toLowerCase();
    return words.some((w) => hay.includes(w));
  });
  if (textHits.length) rows = textHits;

  const matches = rows.slice(0, 3);
  const total = rows.length;

  let opener = "";
  if (env.AI) {
    try {
      const prompt = lang === "ar"
        ? "اكتب جملة واحدة قصيرة بالعربية ترحب بالمشتري وتقول إنك هتدور في مخزون المعارض. ممنوع تذكر أي رقم أو سعر أو موديل عربية."
        : "Write one short friendly sentence in English saying you will look through the showroom stock. Do not mention any number, price or car model.";
      const ai = await env.AI.run("@cf/meta/llama-3.1-8b-fast-v2", {
        messages: [
          { role: "system", content: prompt },
          { role: "user", content: message.slice(0, 200) },
        ],
        max_tokens: 60,
      });
      const aiText =
        (ai && ai.response) ||
        (ai && ai.choices && ai.choices[0] && ai.choices[0].message && ai.choices[0].message.content) ||
        "";
      const line = clean(aiText, 180);
      if (line && !/\d/.test(line)) opener = line;
    } catch {
      opener = "";
    }
  }

  let reply;
  if (!matches.length) {
    reply = lang === "ar"
      ? "مفيش عربية في المخزون الحالي تطابق اللي طلبته. جرّب توسّع الميزانية أو تغيّر نوع العربية، وأنا أدور تاني."
      : "Nothing in the stock matches that right now. Widen the budget or change the body type and I will look again.";
  } else {
    const lines = matches.map((c, i) => {
      const title = `${c.year} ${c.make} ${c.model}`;
      const price = fmtMoney(c.price, c.currency);
      const link = `${host}${base}/car/${c.id}`;
      return lang === "ar"
        ? `${i + 1}) ${title} — ${price} — ${fmtDistance(c.mileage, c.dealer_units)} — ${c.dealer_name}، ${c.dealer_city}\n${link}`
        : `${i + 1}) ${title} — ${price} — ${fmtDistance(c.mileage, c.dealer_units)} — ${c.dealer_name}, ${c.dealer_city}\n${link}`;
    });
    const head = lang === "ar"
      ? `عندنا ${total} عربية مطابقة في المخزون:`
      : `${total} ${total === 1 ? "car matches" : "cars match"} in stock:`;
    const tail = lang === "ar"
      ? "لو حابب، اكتب رقمك وأقرب معرض هيكلمك."
      : "If you like, leave your number and the nearest showroom will call you.";
    reply = [opener, head, lines.join("\n"), tail].filter(Boolean).join("\n\n");
  }

  const phone = extractPhone(message);
  const now = new Date().toISOString();

  await env.DB.prepare(
    "INSERT INTO conversations (id, dealer_slug, lang, created_at, updated_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET updated_at = excluded.updated_at",
  )
    .bind(conversationId, pageDealer || null, lang, now, now)
    .run();

  await env.DB.prepare(
    "INSERT INTO chat_messages (id, conversation_id, role, body, car_ids, created_at) VALUES (?, ?, 'user', ?, ?, ?)",
  )
    .bind("msg_" + randomId(10), conversationId, message, matches.map((m) => m.id).join(","), now)
    .run();

  await env.DB.prepare(
    "INSERT INTO chat_messages (id, conversation_id, role, body, car_ids, created_at) VALUES (?, ?, 'agent', ?, ?, ?)",
  )
    .bind("msg_" + randomId(10), conversationId, reply, matches.map((m) => m.id).join(","), now)
    .run();

  let leadSaved = false;
  if (phone && matches.length) {
    const dealerId = matches[0].dealer_id || (await dealerIdBySlug(env, matches[0].dealer_slug));
    const normalized = normalizePhone(phone) || phone;
    let customerId = null;
    const existing = await env.DB.prepare(
      "SELECT id FROM customers WHERE dealer_id = ? AND phone = ?",
    ).bind(dealerId, normalized).first();
    if (existing) {
      customerId = existing.id;
      await env.DB.prepare("UPDATE customers SET last_seen_at = ? WHERE id = ?").bind(now, customerId).run();
    } else {
      customerId = "cus_" + randomId(10);
      await env.DB.prepare(
        "INSERT INTO customers (id, dealer_id, phone, name, created_at, last_seen_at) VALUES (?, ?, ?, NULL, ?, ?)",
      ).bind(customerId, dealerId, normalized, now, now).run();
    }
    await env.DB.prepare(
      "INSERT INTO leads (id, dealer_id, conversation_id, phone, car_id, message, created_at, customer_id, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'new')",
    ).bind("lead_" + randomId(10), dealerId, conversationId, normalized, matches[0].id, message, now, customerId).run();
    leadSaved = true;
  }

  return json({
    conversation_id: conversationId,
    reply,
    lead_saved: leadSaved,
    cars: matches.map((c) => ({
      id: c.id,
      title: `${c.year} ${c.make} ${c.model}`,
      price: c.price,
      currency: c.currency,
      mileage: c.mileage,
      dealer: c.dealer_name,
      city: c.dealer_city,
      url: `${base}/car/${c.id}`,
    })),
  });
}

async function dealerIdBySlug(env, slug) {
  const row = await env.DB.prepare("SELECT id FROM dealers WHERE slug = ?").bind(slug).first();
  return row ? row.id : null;
}

async function publicLead(request, env) {
  let body;
  try {
    body = await request.json();
  } catch {
    return fail(400, "bad_json", "Body must be JSON");
  }
  const carId = clean(body.car_id, 40);
  if (!carId) return fail(400, "missing_car", "car_id is required");
  const car = await env.DB.prepare(
    "SELECT id, dealer_id, make, model, year FROM cars WHERE id = ?",
  ).bind(carId).first();
  if (!car) return fail(404, "not_found", "Car not found");

  const phone = normalizePhone(clean(body.phone, 30));
  if (!phone) return fail(400, "missing_phone", "A phone number is required");
  const name = clean(body.name, 60);
  const message = clean(body.message, 800);
  const now = new Date().toISOString();

  const existing = await env.DB.prepare(
    "SELECT id FROM customers WHERE dealer_id = ? AND phone = ?",
  ).bind(car.dealer_id, phone).first();
  let customerId = existing && existing.id;
  if (customerId) {
    await env.DB.prepare(
      "UPDATE customers SET last_seen_at = ?, name = COALESCE(NULLIF(?, ''), name) WHERE id = ?",
    ).bind(now, name, customerId).run();
  } else {
    customerId = "cus_" + randomId(10);
    await env.DB.prepare(
      "INSERT INTO customers (id, dealer_id, phone, name, created_at, last_seen_at) VALUES (?, ?, ?, ?, ?, ?)",
    ).bind(customerId, car.dealer_id, phone, name || null, now, now).run();
  }

  const leadId = "lead_" + randomId(10);
  await env.DB.prepare(
    "INSERT INTO leads (id, dealer_id, conversation_id, phone, car_id, message, created_at, customer_id, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'new')",
  ).bind(leadId, car.dealer_id, null, phone, car.id, message || null, now, customerId).run();

  const dealer = await env.DB.prepare(
    "SELECT name, slug, phone, whatsapp FROM dealers WHERE id = ?",
  ).bind(car.dealer_id).first();

  return json(
    {
      ok: true,
      lead_id: leadId,
      dealer: { name: dealer ? dealer.name : null, slug: dealer ? dealer.slug : null },
    },
    201,
  );
}

async function dealerLeads(env, dealer) {
  const { results } = await env.DB.prepare(
    `SELECT l.id, l.phone, l.message, l.created_at, l.car_id,
            l.status, l.notes, l.next_follow_up_at, l.customer_id,
            c.make, c.model, c.year, cu.name AS customer_name
       FROM leads l
       LEFT JOIN cars c ON c.id = l.car_id
       LEFT JOIN customers cu ON cu.id = l.customer_id
      WHERE l.dealer_id = ? ORDER BY l.created_at DESC LIMIT 100`,
  )
    .bind(dealer.id)
    .all();
  return json({ leads: results || [] });
}

/* ------------------------------ API handlers ------------------------------ */

async function handleApi(request, env, url, sub, base) {
  const cookiePath = base || "/";
  const method = request.method;
  const parts = sub.split("/").filter(Boolean);

  // public: GET /api/public/dealer/:slug , GET /api/public/cars/:id
  if (parts[0] === "public") {
    if (parts[1] === "leads" && method === "POST") return publicLead(request, env);
    if (method !== "GET") return fail(405, "method_not_allowed", "GET only");
    if (parts[1] === "dealer" && parts[2]) return publicDealer(env, parts[2], base);
    if (parts[1] === "cars" && parts[2]) return publicCar(env, parts[2], base);
    if (parts[1] === "cars" && !parts[2]) return publicStock(env, url, base);
    return fail(404, "not_found", "Unknown public route");
  }

  if (parts[0] === "ask" && method === "POST") return askVeyra(request, env, base);

  if (parts[0] !== "dealer") return fail(404, "not_found", "Unknown route");

  // unauthenticated dealer routes
  if (parts[1] === "register" && method === "POST") return registerDealer(request, env, cookiePath);
  if (parts[1] === "login" && method === "POST") return loginDealer(request, env, cookiePath);

  const dealer = await currentDealer(request, env);
  if (!dealer) return fail(401, "unauthorized", "Sign in first");

  if (parts[1] === "logout" && method === "POST") {
    const token = cookieFrom(request, SESSION_COOKIE);
    if (token) {
      await env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?")
        .bind(await sha256Hex(token))
        .run();
    }
    return json({ ok: true }, 200, { "set-cookie": sessionCookie("", 0, cookiePath) });
  }

  if (parts[1] === "leads" && method === "GET") return dealerLeads(env, dealer);

  if (parts[1] === "import" && method === "POST") return importCars(request, env, dealer);

  if (parts[1] === "me" && method === "GET") {
    return json({ dealer: publicDealerShape(dealer) });
  }

  if (parts[1] === "cars") {
    if (parts.length === 2 && method === "GET") return listOwnCars(env, dealer, base);
    if (parts.length === 2 && method === "POST") return createCar(request, env, dealer, base);
    if (parts.length === 3) {
      if (method === "PATCH" || method === "PUT") return updateCar(request, env, dealer, parts[2]);
      if (method === "DELETE") return deleteCar(env, dealer, parts[2]);
      if (method === "GET") return getOwnCar(env, dealer, parts[2], base);
    }
    if (parts.length === 4 && parts[3] === "images" && method === "POST") {
      return uploadImages(request, env, dealer, parts[2], base);
    }
  }

  if (parts[1] === "images" && parts[2] && method === "DELETE") {
    return deleteImage(env, dealer, parts[2]);
  }

  return fail(404, "not_found", "Unknown dealer route");
}

function publicDealerShape(d) {
  return {
    id: d.id,
    slug: d.slug,
    name: d.name,
    city: d.city,
    email: d.email,
    phone: d.phone || "",
    whatsapp: d.whatsapp || "",
    currency: d.currency || "USD",
  };
}

async function registerDealer(request, env, cookiePath) {
  let body;
  try {
    body = await request.json();
  } catch {
    return fail(400, "bad_json", "Body must be JSON");
  }
  const email = clean(body.email, 160).toLowerCase();
  const password = typeof body.password === "string" ? body.password : "";
  const name = clean(body.name, 80);
  const city = clean(body.city, 80);
  const phone = clean(body.phone, 40);
  const whatsapp = clean(body.whatsapp, 40) || phone;

  if (!isEmail(email)) return fail(400, "invalid_email", "Enter a valid email address");
  if (password.length < 8) return fail(400, "weak_password", "Password must be at least 8 characters");
  if (name.length < 2) return fail(400, "invalid_name", "Showroom name is required");
  if (city.length < 2) return fail(400, "invalid_city", "City is required");

  const existing = await env.DB.prepare("SELECT id FROM dealers WHERE email = ?").bind(email).first();
  if (existing) return fail(409, "email_taken", "That email already has an account");

  const salt = b64url(crypto.getRandomValues(new Uint8Array(16)));
  const hash = await hashPassword(password, salt);
  const id = "dlr_" + randomId(9);
  let slug = slugify(name);
  for (let i = 0; i < 5; i++) {
    const clash = await env.DB.prepare("SELECT id FROM dealers WHERE slug = ?").bind(slug).first();
    if (!clash) break;
    slug = slugify(name) + "-" + randomId(3).toLowerCase();
  }
  const now = new Date().toISOString();
  const currency = clean(body.currency, 3).toUpperCase() || "USD";

  await env.DB.prepare(
    `INSERT INTO dealers (id, slug, name, city, email, phone, whatsapp, currency,
                          password_hash, password_salt, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(id, slug, name, city, email, phone, whatsapp, currency, hash, salt, now)
    .run();

  const token = await createSession(env, id);
  return json(
    {
      dealer: publicDealerShape({
        id, slug, name, city, email, phone, whatsapp, currency,
      }),
    },
    201,
    { "set-cookie": sessionCookie(token, SESSION_DAYS * 86400, cookiePath) },
  );
}

async function loginDealer(request, env, cookiePath) {
  let body;
  try {
    body = await request.json();
  } catch {
    return fail(400, "bad_json", "Body must be JSON");
  }
  const email = clean(body.email, 160).toLowerCase();
  const password = typeof body.password === "string" ? body.password : "";
  if (!email || !password) return fail(400, "missing_fields", "Email and password are required");

  const row = await env.DB.prepare("SELECT * FROM dealers WHERE email = ?").bind(email).first();
  const generic = fail(401, "bad_credentials", "Email or password is incorrect");
  if (!row) return generic;

  const hash = await hashPassword(password, row.password_salt);
  if (!constantTimeEqual(hash, row.password_hash)) return generic;

  const token = await createSession(env, row.id);
  return json(
    { dealer: publicDealerShape(row) },
    200,
    { "set-cookie": sessionCookie(token, SESSION_DAYS * 86400, cookiePath) },
  );
}

async function carsForDealer(env, dealerId, onlyId, base) {
  const params = [dealerId];
  let sql = `SELECT c.* FROM cars c WHERE c.dealer_id = ?`;
  if (onlyId) {
    sql += " AND c.id = ?";
    params.push(onlyId);
  }
  sql += " ORDER BY c.created_at DESC";
  const { results } = await env.DB.prepare(sql).bind(...params).all();
  const cars = results || [];
  if (!cars.length) return [];
  const ids = cars.map((c) => c.id);
  const placeholders = ids.map(() => "?").join(",");
  const imgs = await env.DB.prepare(
    `SELECT id, car_id, key, position FROM car_images WHERE car_id IN (${placeholders}) ORDER BY position ASC`,
  )
    .bind(...ids)
    .all();
  const byCar = {};
  for (const im of imgs.results || []) {
    (byCar[im.car_id] ||= []).push({ id: im.id, url: `${base}/img/${im.key}`, key: im.key });
  }
  return cars.map((c) => shapeCar(c, byCar[c.id] || [], base));
}

function shapeCar(c, images, base) {
  return {
    id: c.id,
    make: c.make,
    model: c.model,
    year: c.year,
    price: c.price,
    mileage: c.mileage,
    fuel: c.fuel || "",
    gearbox: c.gearbox || "",
    body: c.body || "",
    color: c.color || "",
    description: c.description || "",
    status: c.status || "available",
    created_at: c.created_at,
    updated_at: c.updated_at,
    images,
  };
}

async function listOwnCars(env, dealer, base) {
  const cars = await carsForDealer(env, dealer.id, null, base);
  return json({ cars });
}

async function getOwnCar(env, dealer, id, base) {
  const cars = await carsForDealer(env, dealer.id, id, base);
  if (!cars.length) return fail(404, "not_found", "Car not found");
  return json({ car: cars[0] });
}

function readCarBody(body) {
  const out = {
    make: clean(body.make, 40),
    model: clean(body.model, 60),
    year: intOrNull(body.year, 1950, 2100),
    price: intOrNull(body.price, 0, 1e9),
    mileage: intOrNull(body.mileage ?? 0, 0, 2e6),
    fuel: clean(body.fuel, 20),
    gearbox: clean(body.gearbox, 30),
    body: clean(body.body, 20),
    color: clean(body.color, 30),
    description: clean(body.description, 2000),
    status: ["available", "reserved", "sold"].includes(body.status) ? body.status : "available",
  };
  const errors = [];
  if (!out.make) errors.push("make");
  if (!out.model) errors.push("model");
  if (out.year === null) errors.push("year");
  if (out.price === null) errors.push("price");
  if (out.mileage === null) errors.push("mileage");
  return { out, errors };
}

async function createCar(request, env, dealer, base) {
  let body;
  try {
    body = await request.json();
  } catch {
    return fail(400, "bad_json", "Body must be JSON");
  }
  const { out, errors } = readCarBody(body);
  if (errors.length) return fail(400, "invalid_fields", `Check: ${errors.join(", ")}`);

  const id = "car_" + randomId(10);
  const now = new Date().toISOString();
  await env.DB.prepare(
    `INSERT INTO cars (id, dealer_id, make, model, year, price, mileage, fuel, gearbox, body,
                       color, description, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      id, dealer.id, out.make, out.model, out.year, out.price, out.mileage, out.fuel,
      out.gearbox, out.body, out.color, out.description, out.status, now, now,
    )
    .run();

  const cars = await carsForDealer(env, dealer.id, id, base);
  return json({ car: cars[0] }, 201);
}

async function importCars(request, env, dealer) {
  let body;
  try {
    body = await request.json();
  } catch {
    return fail(400, "bad_json", "Body must be JSON");
  }
  const rows = Array.isArray(body.rows) ? body.rows.slice(0, 300) : [];
  if (!rows.length) return fail(400, "no_rows", "No rows to import");

  const now = new Date().toISOString();
  const stmts = [];
  const skipped = [];
  rows.forEach((row, i) => {
    const { out, errors } = readCarBody(row || {});
    if (errors.length) {
      skipped.push({ line: i + 1, reason: errors.join(", ") });
      return;
    }
    stmts.push(
      env.DB.prepare(
        `INSERT INTO cars (id, dealer_id, make, model, year, price, mileage, fuel, gearbox, body,
                           color, description, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(
        "car_" + randomId(10), dealer.id, out.make, out.model, out.year, out.price, out.mileage,
        out.fuel, out.gearbox, out.body, out.color, out.description, out.status, now, now,
      ),
    );
  });

  if (stmts.length) await env.DB.batch(stmts);
  return json({ inserted: stmts.length, skipped });
}

async function updateCar(request, env, dealer, id) {
  let body;
  try {
    body = await request.json();
  } catch {
    return fail(400, "bad_json", "Body must be JSON");
  }
  const owned = await env.DB.prepare("SELECT id FROM cars WHERE id = ? AND dealer_id = ?")
    .bind(id, dealer.id)
    .first();
  if (!owned) return fail(404, "not_found", "Car not found");

  const { out, errors } = readCarBody(body);
  if (errors.length) return fail(400, "invalid_fields", `Check: ${errors.join(", ")}`);

  await env.DB.prepare(
    `UPDATE cars SET make = ?, model = ?, year = ?, price = ?, mileage = ?, fuel = ?,
                     gearbox = ?, body = ?, color = ?, description = ?, status = ?, updated_at = ?
      WHERE id = ? AND dealer_id = ?`,
  )
    .bind(
      out.make, out.model, out.year, out.price, out.mileage, out.fuel, out.gearbox, out.body,
      out.color, out.description, out.status, new Date().toISOString(), id, dealer.id,
    )
    .run();

  const cars = await carsForDealer(env, dealer.id, id);
  return json({ car: cars[0] });
}

async function deleteCar(env, dealer, id) {
  const owned = await env.DB.prepare("SELECT id FROM cars WHERE id = ? AND dealer_id = ?")
    .bind(id, dealer.id)
    .first();
  if (!owned) return fail(404, "not_found", "Car not found");

  const imgs = await env.DB.prepare("SELECT key FROM car_images WHERE car_id = ?").bind(id).all();
  for (const im of imgs.results || []) {
    try {
      await env.MEDIA.delete(im.key);
    } catch {
      /* media cleanup is best effort */
    }
  }
  await env.DB.prepare("DELETE FROM car_images WHERE car_id = ?").bind(id).run();
  await env.DB.prepare("DELETE FROM cars WHERE id = ? AND dealer_id = ?")
    .bind(id, dealer.id)
    .run();
  return json({ ok: true, deleted: id });
}

async function uploadImages(request, env, dealer, carId, base) {
  const owned = await env.DB.prepare("SELECT id FROM cars WHERE id = ? AND dealer_id = ?")
    .bind(carId, dealer.id)
    .first();
  if (!owned) return fail(404, "not_found", "Car not found");

  const form = await request.formData();
  const files = form.getAll("images").filter((f) => typeof f === "object" && f && f.size > 0);
  if (!files.length) return fail(400, "no_files", "No images uploaded");

  const existing = await env.DB.prepare("SELECT COUNT(*) AS n FROM car_images WHERE car_id = ?")
    .bind(carId)
    .first();
  const room = MAX_IMAGES - (existing?.n || 0);
  if (room <= 0) return fail(400, "too_many_images", `A car can have at most ${MAX_IMAGES} photos`);

  const saved = [];
  for (const file of files.slice(0, room)) {
    if (file.size > MAX_IMAGE_BYTES) {
      return fail(413, "file_too_large", "Each photo must be under 6 MB");
    }
    const type = file.type || "";
    const ext = type === "image/png" ? "png" : type === "image/webp" ? "webp" : "jpg";
    if (!/^image\/(jpeg|jpg|png|webp)$/.test(type)) {
      return fail(415, "unsupported_type", "Use JPG, PNG or WebP photos");
    }
    const key = `cars/${dealer.id}/${carId}/${randomId(12)}.${ext}`;
    await env.MEDIA.put(key, await file.arrayBuffer(), {
      metadata: { contentType: type === "image/jpg" ? "image/jpeg" : type },
    });
    const id = "img_" + randomId(10);
    const position = (existing?.n || 0) + saved.length;
    await env.DB.prepare(
      "INSERT INTO car_images (id, car_id, key, position, created_at) VALUES (?, ?, ?, ?, ?)",
    )
      .bind(id, carId, key, position, new Date().toISOString())
      .run();
    saved.push({ id, url: `${base}/img/${key}` });
  }
  return json({ images: saved }, 201);
}

async function deleteImage(env, dealer, imageId) {
  const row = await env.DB.prepare(
    `SELECT i.id, i.key FROM car_images i
       JOIN cars c ON c.id = i.car_id
      WHERE i.id = ? AND c.dealer_id = ?`,
  )
    .bind(imageId, dealer.id)
    .first();
  if (!row) return fail(404, "not_found", "Photo not found");
  try {
    await env.MEDIA.delete(row.key);
  } catch {
    /* best effort */
  }
  await env.DB.prepare("DELETE FROM car_images WHERE id = ?").bind(imageId).run();
  return json({ ok: true });
}

// Public marketplace: every available car from every showroom, filterable.
async function publicStock(env, url, base) {
  const p = url.searchParams;
  const where = ["c.status = 'available'", "COALESCE(d.is_demo, 0) = 0"];
  const args = [];
  const q = clean(p.get("q"), 60);
  if (q) {
    where.push("(lower(c.make || ' ' || c.model || ' ' || COALESCE(c.body,'') || ' ' || COALESCE(c.color,'')) LIKE ?)");
    args.push("%" + q.toLowerCase() + "%");
  }
  const eq = (param, col) => {
    const v = clean(p.get(param), 40);
    if (v) { where.push(col + " = ?"); args.push(v); }
  };
  eq("make", "c.make");
  eq("body", "c.body");
  eq("fuel", "c.fuel");
  eq("gearbox", "c.gearbox");
  eq("city", "d.city");
  const num = (param, clause, min) => {
    const v = parseInt(p.get(param) || "", 10);
    if (!isNaN(v) && v > 0) { where.push(clause); args.push(v); }
  };
  num("year_min", "c.year >= ?");
  num("year_max", "c.year <= ?");
  num("price_min", "c.price >= ?");
  num("price_max", "c.price <= ?");
  num("mileage_max", "c.mileage <= ?");

  const sort = clean(p.get("sort"), 20);
  const order =
    sort === "price_desc" ? "c.price DESC" :
    sort === "newest" ? "c.created_at DESC" :
    sort === "mileage" ? "c.mileage ASC" : "c.price ASC";
  const limit = Math.min(48, Math.max(1, parseInt(p.get("limit") || "24", 10) || 24));
  const offset = Math.max(0, parseInt(p.get("offset") || "0", 10) || 0);
  const w = where.join(" AND ");

  const countRow = await env.DB.prepare(
    "SELECT COUNT(*) AS n FROM cars c JOIN dealers d ON d.id = c.dealer_id WHERE " + w,
  ).bind(...args).first();

  const list = await env.DB.prepare(
    "SELECT c.*, d.name AS dealer_name, d.slug AS dealer_slug, d.city AS dealer_city, d.currency AS currency, d.units AS dealer_units " +
      "FROM cars c JOIN dealers d ON d.id = c.dealer_id WHERE " + w +
      " ORDER BY " + order + " LIMIT ? OFFSET ?",
  ).bind(...args, limit, offset).all();

  const rows = list.results || [];
  const ids = rows.map((r) => r.id);
  const byCar = {};
  if (ids.length) {
    const ph = ids.map(() => "?").join(",");
    const imgs = await env.DB.prepare(
      "SELECT car_id, key FROM car_images WHERE car_id IN (" + ph + ") ORDER BY position ASC",
    ).bind(...ids).all();
    for (const im of imgs.results || []) {
      (byCar[im.car_id] = byCar[im.car_id] || []).push({ url: base + "/img/" + im.key, key: im.key });
    }
  }
  const cars = rows.map((r) => {
    const shaped = shapeCar(r, byCar[r.id] || [], base);
    shaped.currency = r.currency || "USD";
    shaped.units = r.dealer_units || "km";
    shaped.dealer = { name: r.dealer_name, slug: r.dealer_slug, city: r.dealer_city, units: shaped.units };
    return shaped;
  });

  const facet = async (sql) => {
    const r = await env.DB.prepare(sql).all();
    return (r.results || []).map((x) => ({ value: x.v, count: x.n }));
  };
  const facets = {
    makes: await facet("SELECT c.make AS v, COUNT(*) AS n FROM cars c JOIN dealers d ON d.id = c.dealer_id WHERE c.status = 'available' AND COALESCE(d.is_demo, 0) = 0 GROUP BY c.make ORDER BY n DESC, v ASC"),
    bodies: await facet("SELECT c.body AS v, COUNT(*) AS n FROM cars c JOIN dealers d ON d.id = c.dealer_id WHERE c.status = 'available' AND COALESCE(d.is_demo, 0) = 0 AND c.body IS NOT NULL AND c.body <> '' GROUP BY c.body ORDER BY n DESC"),
    fuels: await facet("SELECT c.fuel AS v, COUNT(*) AS n FROM cars c JOIN dealers d ON d.id = c.dealer_id WHERE c.status = 'available' AND COALESCE(d.is_demo, 0) = 0 AND c.fuel IS NOT NULL AND c.fuel <> '' GROUP BY c.fuel ORDER BY n DESC"),
    gearboxes: await facet("SELECT c.gearbox AS v, COUNT(*) AS n FROM cars c JOIN dealers d ON d.id = c.dealer_id WHERE c.status = 'available' AND COALESCE(d.is_demo, 0) = 0 AND c.gearbox IS NOT NULL AND c.gearbox <> '' GROUP BY c.gearbox ORDER BY n DESC"),
    cities: await facet("SELECT d.city AS v, COUNT(*) AS n FROM cars c JOIN dealers d ON d.id = c.dealer_id WHERE c.status = 'available' AND COALESCE(d.is_demo, 0) = 0 GROUP BY d.city ORDER BY n DESC"),
  };
  const range = await env.DB.prepare(
    "SELECT MIN(c.price) AS pmin, MAX(c.price) AS pmax, MIN(c.year) AS ymin, MAX(c.year) AS ymax FROM cars c JOIN dealers d ON d.id = c.dealer_id WHERE c.status = 'available' AND COALESCE(d.is_demo, 0) = 0",
  ).first();

  const demoRow = await env.DB.prepare(
    "SELECT COUNT(*) AS n FROM cars c JOIN dealers d ON d.id = c.dealer_id WHERE c.status = 'available' AND d.is_demo = 1",
  ).first();

  return json({
    total: (countRow && countRow.n) || 0,
    demo: (demoRow && demoRow.n) || 0,
    limit,
    offset,
    cars,
    facets,
    range: range || {},
  });
}

async function publicDealer(env, slug, base) {
  const dealer = await env.DB.prepare(
    "SELECT id, slug, name, city, phone, whatsapp, currency, units FROM dealers WHERE slug = ?",
  )
    .bind(slug)
    .first();
  if (!dealer) return fail(404, "not_found", "Showroom not found");
  const cars = await carsForDealer(env, dealer.id, null, base);
  return json({ dealer, cars: cars.filter((c) => c.status !== "sold") });
}

async function publicCar(env, id, base) {
  const row = await env.DB.prepare(
    `SELECT c.*, d.slug AS dealer_slug, d.name AS dealer_name, d.city AS dealer_city,
            d.phone AS dealer_phone, d.whatsapp AS dealer_whatsapp, d.currency AS dealer_currency
       FROM cars c JOIN dealers d ON d.id = c.dealer_id
      WHERE c.id = ?`,
  )
    .bind(id)
    .first();
  if (!row) return fail(404, "not_found", "Car not found");
  const imgs = await env.DB.prepare(
    "SELECT id, key, position FROM car_images WHERE car_id = ? ORDER BY position ASC",
  )
    .bind(id)
    .all();
  const car = shapeCar(row, (imgs.results || []).map((i) => ({
    id: i.id,
    key: i.key,
    url: `${base}/img/${i.key}`,
  })), base);
  return json({
    car,
    dealer: {
      slug: row.dealer_slug,
      name: row.dealer_name,
      city: row.dealer_city,
      phone: row.dealer_phone || "",
      whatsapp: row.dealer_whatsapp || "",
      currency: row.dealer_currency || "USD",
    },
  });
}

/* --------------------------------- images --------------------------------- */

async function serveImage(env, key, ctx) {
  const cache = caches.default;
  const cacheKey = new Request(`${ORIGIN}/__veyera_img_cache/${key}`, { method: "GET" });
  const hit = await cache.match(cacheKey);
  if (hit) return hit;

  const { value, metadata } = await env.MEDIA.getWithMetadata(key, "arrayBuffer");
  if (!value) return new Response("Not found", { status: 404 });
  const res = new Response(value, {
    headers: {
      "content-type": (metadata && metadata.contentType) || "image/jpeg",
      "cache-control": "public, max-age=31536000, immutable",
    },
  });
  ctx.waitUntil(cache.put(cacheKey, res.clone()));
  return res;
}

/* --------------------------- HTML + Open Graph ---------------------------- */

async function loadShell(ctx, shellUrl) {
  const target = shellUrl || SHELL_URL;
  const cache = caches.default;
  const key = new Request(target, { method: "GET" });
  let res = await cache.match(key);
  if (!res) {
    res = await fetch(target, { cf: { cacheTtl: 60 } });
    if (!res.ok) throw new Error("shell fetch failed");
    res = new Response(res.body, res);
    res.headers.set("cache-control", "public, max-age=30");
    ctx.waitUntil(cache.put(key, res.clone()));
  }
  return await res.text();
}

function injectMeta(html, { title, description, image, canonical }) {
  let out = html;
  const set = (re, replacement) => {
    if (re.test(out)) out = out.replace(re, replacement);
    else out = out.replace("</head>", `${replacement}\n</head>`);
  };
  out = out.replace(/<title>[\s\S]*?<\/title>/, `<title>${escapeHtml(title)}</title>`);
  set(/<meta name="description" content="[^"]*"[^>]*>/, `<meta name="description" content="${escapeHtml(description)}">`);
  set(/<meta property="og:title" content="[^"]*"[^>]*>/, `<meta property="og:title" content="${escapeHtml(title)}">`);
  set(/<meta property="og:description" content="[^"]*"[^>]*>/, `<meta property="og:description" content="${escapeHtml(description)}">`);
  set(/<meta property="og:type" content="[^"]*"[^>]*>/, `<meta property="og:type" content="website">`);
  set(/<meta property="og:image" content="[^"]*"[^>]*>/, `<meta property="og:image" content="${escapeHtml(image)}">`);
  set(/<meta property="og:url" content="[^"]*"[^>]*>/, `<meta property="og:url" content="${escapeHtml(canonical)}">`);
  set(/<meta name="twitter:card" content="[^"]*"[^>]*>/, `<meta name="twitter:card" content="summary_large_image">`);
  set(/<meta name="twitter:image" content="[^"]*"[^>]*>/, `<meta name="twitter:image" content="${escapeHtml(image)}">`);
  set(/<link rel="canonical" href="[^"]*"[^>]*>/, `<link rel="canonical" href="${escapeHtml(canonical)}">`);
  const sep = canonical.indexOf("?") === -1 ? "?" : "&";
  const alternates =
    `<link rel="alternate" hreflang="en" href="${escapeHtml(canonical)}">` +
    `<link rel="alternate" hreflang="ar" href="${escapeHtml(canonical + sep + "lang=ar")}">` +
    `<link rel="alternate" hreflang="x-default" href="${escapeHtml(canonical)}">`;
  out = out.replace("</head>", alternates + "\n</head>");
  if (!/property="og:url"/.test(html)) {
    out = out.replace("</head>", `<meta property="og:url" content="${escapeHtml(canonical)}">\n</head>`);
  }
  if (!/name="twitter:image"/.test(html)) {
    out = out.replace("</head>", `<meta name="twitter:image" content="${escapeHtml(image)}">\n</head>`);
  }
  return out;
}

function htmlResponse(html, status = 200) {
  return new Response(html, {
    status,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "public, max-age=60",
    },
  });
}

async function htmlWithMeta(request, env, url, ctx, base) {
  const host = url.origin;
  const path = url.pathname;
  let meta = null;

  if (path.startsWith("/car/")) {
    const id = decodeURIComponent(path.slice("/car/".length).split("/")[0] || "");
    if (id) {
      const row = await env.DB.prepare(
        `SELECT c.*, d.name AS dealer_name, d.city AS dealer_city, d.currency AS dealer_currency
           FROM cars c JOIN dealers d ON d.id = c.dealer_id WHERE c.id = ?`,
      )
        .bind(id)
        .first();
      if (row) {
        const first = await env.DB.prepare(
          "SELECT key FROM car_images WHERE car_id = ? ORDER BY position ASC LIMIT 1",
        )
          .bind(id)
          .first();
        const title = `${row.year} ${row.make} ${row.model} — ${row.dealer_name}`;
        const bits = [
          fmtMoney(row.price, row.dealer_currency),
          fmtKm(row.mileage),
          row.fuel || null,
          row.gearbox || null,
          row.dealer_city || null,
        ].filter(Boolean);
        const description = bits.join(" · ");
        const image = first
          ? `${host}${base}/img/${first.key}`
          : `${host}${base}/cars/vantis-gt-r.jpg`;
        meta = { title, description, image, canonical: `${host}${base}/car/${id}` };
      }
    }
  }

  const dealerPrefix = path.startsWith("/d/") ? "/d/" : path === "/dealer" || path.startsWith("/dealer/") ? "/dealer/" : null;
  if (!meta && dealerPrefix) {
    const slug = decodeURIComponent(path.slice(dealerPrefix.length).split("/")[0] || "");
    if (slug && !["login", "register", "dashboard"].includes(slug)) {
      const dealer = await env.DB.prepare(
        "SELECT id, name, city, slug FROM dealers WHERE slug = ?",
      )
        .bind(slug)
        .first();
      if (dealer) {
        const count = await env.DB.prepare(
          "SELECT COUNT(*) AS n FROM cars WHERE dealer_id = ? AND status != 'sold'",
        )
          .bind(dealer.id)
          .first();
        const first = await env.DB.prepare(
          `SELECT i.key FROM car_images i JOIN cars c ON c.id = i.car_id
            WHERE c.dealer_id = ? AND c.status != 'sold' ORDER BY c.created_at DESC, i.position ASC LIMIT 1`,
        )
          .bind(dealer.id)
          .first();
        meta = {
          title: `${dealer.name} — ${dealer.city} | Veyra`,
          description: `${count?.n || 0} cars in stock at ${dealer.name}, ${dealer.city}. Prices, mileage and photos on Veyra.`,
          image: first
            ? `${host}${base}/img/${first.key}`
            : `${host}${base}/cars/vantis-gt-r.jpg`,
          canonical: `${host}${base}/d/${dealer.slug}`,
        };
      }
    }
  }

  const shellForHost = shellUrl(base);
  if (!meta) {
    const origin = await fetch(ORIGIN + (base ? PREFIX : APP_ORIGIN_PATH) + path + "/index.html");
    if (origin.ok) return origin;
    return htmlResponse(await loadShell(ctx, shellForHost));
  }
  return htmlResponse(injectMeta(await loadShell(ctx, shellUrl(base)), meta));
}

/* ---------------------------------- entry --------------------------------- */

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const base = siteBase(url);
    let path = url.pathname;

    if (base) {
      if (path === base) return Response.redirect(url.origin + base + "/", 301);
      if (!path.startsWith(base + "/")) {
        // Outside the preview path on the shared host: leave it to the origin.
        return fetch(request);
      }
      path = path.slice(base.length) || "/";
    }

    try {
      if (path === "/api" || path.startsWith("/api/")) {
        return await handleApi(request, env, url, path.slice("/api".length), base);
      }
      if (path.startsWith("/img/")) {
        return await serveImage(env, decodeURIComponent(path.slice("/img/".length)), ctx);
      }
      if (path.startsWith("/car/") || path.startsWith("/d/") || path === "/dealer" || path.startsWith("/dealer/")) {
        return await htmlWithMeta(request, env, url, ctx, base);
      }
      // Static files: on the app host they live under APP_ORIGIN_PATH on the origin.
      if (!base) {
        const isDoc = path === "/" || path.endsWith("/") || path.endsWith(".html");
        // Documents carry the bundle hash, so never let the edge serve a stale copy.
        const originUrl = ORIGIN + APP_ORIGIN_PATH + path + (isDoc ? "?v=" + SHELL_VERSION : "");
        const res = await fetch(originUrl, { cf: { cacheTtl: isDoc ? 60 : 300 } });
        if (res.ok) return res;
        return htmlResponse(await loadShell(ctx, ORIGIN + APP_ORIGIN_PATH + "/index.html"));
      }
      return fetch(request);
    } catch (err) {
      return json({ error: "server_error", message: String(err && err.message ? err.message : err) }, 500);
    }
  },
};
