interface Env { DB: D1Database }
type User = { id: string; full_name: string; email: string; role: "customer" | "admin"; email_verified_at: string | null; is_active: number };
const SESSION_COOKIE = "koasta_session";
const CSRF_COOKIE = "koasta_csrf";
const SESSION_SECONDS = 60 * 60 * 24 * 30;
const ITERATIONS = 310000;

function json(data: unknown, status = 200, headers: HeadersInit = {}) {
  return Response.json(data, { status, headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", ...headers } });
}
function jsonWithCookies(data: unknown, status: number, cookies: string[]) {
  const response = json(data, status);
  const headers = new Headers(response.headers);
  for (const value of cookies) headers.append("Set-Cookie", value);
  return new Response(response.body, { status, headers });
}
function cookie(request: Request, name: string): string | null {
  const raw = request.headers.get("Cookie") || "";
  const part = raw.split(";").map(v => v.trim()).find(v => v.startsWith(name + "="));
  return part ? decodeURIComponent(part.slice(name.length + 1)) : null;
}
function cookieHeader(name: string, value: string, maxAge: number, httpOnly: boolean) {
  return `${name}=${encodeURIComponent(value)}; Path=/; Max-Age=${maxAge}; Secure; SameSite=Lax${httpOnly ? "; HttpOnly" : ""}`;
}
function randomToken(bytes = 32) {
  const data = crypto.getRandomValues(new Uint8Array(bytes));
  let binary = "";
  for (const b of data) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}
async function digest(value: string) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes)).map(b => b.toString(16).padStart(2, "0")).join("");
}
async function hashPassword(password: string) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: ITERATIONS }, key, 256);
  const toHex = (v: Uint8Array) => Array.from(v).map(b => b.toString(16).padStart(2, "0")).join("");
  return `pbkdf2$${ITERATIONS}$${toHex(salt)}$${toHex(new Uint8Array(bits))}`;
}
async function verifyPassword(password: string, stored: string) {
  const [scheme, rounds, saltHex, hashHex] = stored.split("$");
  if (scheme !== "pbkdf2" || Number(rounds) !== ITERATIONS || !saltHex || !hashHex) return false;
  const salt = new Uint8Array(saltHex.match(/.{2}/g)!.map(v => parseInt(v, 16)));
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: ITERATIONS }, key, 256);
  const actual = Array.from(new Uint8Array(bits)).map(b => b.toString(16).padStart(2, "0")).join("");
  if (actual.length !== hashHex.length) return false;
  let diff = 0;
  for (let i = 0; i < actual.length; i++) diff |= actual.charCodeAt(i) ^ hashHex.charCodeAt(i);
  return diff === 0;
}
async function rateLimit(db: D1Database, action: string, subject: string) {
  const key = await digest(subject);
  const id = await digest(action + ":" + key);
  await db.prepare(`INSERT INTO auth_rate_limits (id, action, subject_hash, window_started_at, attempt_count, updated_at)
    VALUES (?, ?, ?, datetime('now'), 1, datetime('now'))
    ON CONFLICT(action, subject_hash) DO UPDATE SET
      attempt_count = CASE WHEN datetime(auth_rate_limits.window_started_at) <= datetime('now','-15 minutes') THEN 1 ELSE auth_rate_limits.attempt_count + 1 END,
      window_started_at = CASE WHEN datetime(auth_rate_limits.window_started_at) <= datetime('now','-15 minutes') THEN datetime('now') ELSE auth_rate_limits.window_started_at END,
      blocked_until = CASE WHEN datetime(auth_rate_limits.window_started_at) <= datetime('now','-15 minutes') THEN NULL WHEN auth_rate_limits.attempt_count >= 9 THEN datetime('now','+15 minutes') ELSE auth_rate_limits.blocked_until END,
      updated_at = datetime('now')`).bind(id, action, key).run();
  const row = await db.prepare("SELECT attempt_count, blocked_until FROM auth_rate_limits WHERE action=? AND subject_hash=?").bind(action, key).first<{attempt_count:number;blocked_until:string|null}>();
  return !!row?.blocked_until && Date.parse(row.blocked_until + "Z") > Date.now() || (row?.attempt_count || 0) > 10;
}
async function createSession(db: D1Database, user: User, request: Request) {
  const session = randomToken();
  const csrf = randomToken(24);
  const now = new Date();
  const expires = new Date(now.getTime() + SESSION_SECONDS * 1000).toISOString();
  await db.prepare("INSERT INTO sessions (id,user_id,token_hash,csrf_token_hash,expires_at,ip_hash,user_agent) VALUES (?,?,?,?,?,?,?)")
    .bind(crypto.randomUUID(), user.id, await digest(session), await digest(csrf), expires,
      await digest(request.headers.get("CF-Connecting-IP") || "unknown"),
      (request.headers.get("User-Agent") || "").slice(0, 300)).run();
  await db.prepare("UPDATE users SET last_login_at=CURRENT_TIMESTAMP WHERE id=?").bind(user.id).run();
  return { session, csrf, expires };
}
async function currentUser(db: D1Database, request: Request) {
  const token = cookie(request, SESSION_COOKIE);
  if (!token) return null;
  return await db.prepare(`SELECT u.id,u.full_name,u.email,u.role,u.email_verified_at,u.is_active
    FROM sessions s JOIN users u ON u.id=s.user_id
    WHERE s.token_hash=? AND datetime(s.expires_at)>datetime('now') AND u.is_active=1`)
    .bind(await digest(token)).first<User>();
}
function userView(user: User) {
  return { id: user.id, fullName: user.full_name, email: user.email, role: user.role, emailVerified: !!user.email_verified_at };
}
export const onRequest: PagesFunction<Env> = async ({ request, env }) => {
  if (request.method === "GET") {
    try {
      const user = await currentUser(env.DB, request);
      return user ? json({ authenticated: true, user: userView(user) }) : json({ authenticated: false, user: null }, 401);
    } catch { return json({ error: "Account service is temporarily unavailable." }, 503); }
  }
  if (request.method !== "POST") return json({ error: "Method not allowed." }, 405, { Allow: "GET, POST" });
  let body: { action?: string; fullName?: string; email?: string; password?: string };
  try { body = await request.json(); } catch { return json({ error: "Please submit valid JSON." }, 400); }
  const action = body.action;
  if (!["register", "login", "logout"].includes(action || "")) return json({ error: "Unsupported account action." }, 400);
  try {
    if (action === "logout") {
      const user = await currentUser(env.DB, request);
      const sessionToken = cookie(request, SESSION_COOKIE);
      const csrf = cookie(request, CSRF_COOKIE);
      if (!user || !sessionToken || !csrf || request.headers.get("X-CSRF-Token") !== csrf) return json({ error: "Your session could not be verified. Please refresh and try again." }, 403);
      const stored = await env.DB.prepare("SELECT csrf_token_hash FROM sessions WHERE token_hash=?").bind(await digest(sessionToken)).first<{csrf_token_hash:string}>();
      if (!stored || stored.csrf_token_hash !== await digest(csrf)) return json({ error: "Your session could not be verified." }, 403);
      await env.DB.prepare("DELETE FROM sessions WHERE token_hash=?").bind(await digest(sessionToken)).run();
      return jsonWithCookies({ success: true }, 200, [cookieHeader(SESSION_COOKIE, "", 0, true), cookieHeader(CSRF_COOKIE, "", 0, false)]);
    }
    const email = String(body.email || "").trim().toLowerCase();
    const password = String(body.password || "");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) return json({ error: "Enter a valid email address." }, 400);
    if (await rateLimit(env.DB, action, email + ":" + (request.headers.get("CF-Connecting-IP") || "unknown"))) return json({ error: "Too many attempts. Please wait 15 minutes and try again." }, 429);
    if (action === "register") {
      const fullName = String(body.fullName || "").trim().replace(/\s+/g, " ");
      if (fullName.length < 2 || fullName.length > 100) return json({ error: "Enter your full name (2–100 characters)." }, 400);
      if (password.length < 12 || password.length > 128) return json({ error: "Use a password between 12 and 128 characters." }, 400);
      const existing = await env.DB.prepare("SELECT id FROM users WHERE email=?").bind(email).first();
      if (existing) return json({ error: "An account with this email already exists. Try signing in instead." }, 409);
      const id = crypto.randomUUID();
      await env.DB.prepare("INSERT INTO users (id,full_name,email,password_hash,role) VALUES (?,?,?,?, 'customer')")
        .bind(id, fullName, email, await hashPassword(password)).run();
      const user = await env.DB.prepare("SELECT id,full_name,email,role,email_verified_at,is_active FROM users WHERE id=?").bind(id).first<User>();
      if (!user) return json({ error: "Your account could not be created. Please try again." }, 500);
      const session = await createSession(env.DB, user, request);
      return json({ success: true, user: userView(user), message: "Your account is ready. Email verification will be enabled when the store email service is configured." }, 201,
        { "Set-Cookie": [cookieHeader(SESSION_COOKIE, session.session, SESSION_SECONDS, true), cookieHeader(CSRF_COOKIE, session.csrf, SESSION_SECONDS, false)].join(", ") });
    }
    if (password.length > 128) return json({ error: "Invalid email or password." }, 401);
    const userRow = await env.DB.prepare("SELECT id,full_name,email,role,email_verified_at,is_active,password_hash FROM users WHERE email=?").bind(email)
      .first<User & {password_hash:string}>();
    const valid = !!userRow && userRow.is_active === 1 && await verifyPassword(password, userRow.password_hash);
    if (!valid || !userRow) return json({ error: "Invalid email or password." }, 401);
    const session = await createSession(env.DB, userRow, request);
    return json({ success: true, user: userView(userRow) }, 200,
      { "Set-Cookie": [cookieHeader(SESSION_COOKIE, session.session, SESSION_SECONDS, true), cookieHeader(CSRF_COOKIE, session.csrf, SESSION_SECONDS, false)].join(", ") });
  } catch (error) {
    return json({ error: "Account service is temporarily unavailable. Please try again shortly." }, 503);
  }
};
