// Worker entry point. Static files in ./public are served before this runs,
// so it only sees requests that don't match a file.

import { html, redirect, form, isSameOrigin, normaliseEmail, nowIso, escape } from "./lib/http.js";
import { randomToken, sha256, newId } from "./lib/crypto.js";
import {
  currentMember,
  createSession,
  clearSessionCookie,
  endSession,
  endAllSessions,
  issueCode,
  checkCode,
  isActive,
} from "./auth.js";
import { sendCode } from "./email.js";
import * as views from "./views.js";
import { page, notFound } from "./app.js";
import { catalogRoutes } from "./routes/catalog.js";
import { imageRoutes } from "./routes/images.js";
import { memberRoutes } from "./routes/members.js";
import { homeRoutes } from "./routes/home.js";
import { loadImage } from "./images.js";
import { logStatement } from "./moderation.js";
import { moderationRoutes } from "./routes/moderation.js";
import { privacyRoutes } from "./routes/privacy.js";
import { ogRoutes } from "./routes/og.js";
import { feedbackRoutes } from "./routes/feedback.js";
import { cleanUp } from "./cleanup.js";

const INVITE_DAYS = 14;
const ROLES = ["member", "moderator", "admin"];

export default {
  async fetch(request, env) {
    const ctx = { request, env, url: new URL(request.url), member: null, params: {} };
    try {
      return await respond(ctx);
    } catch (err) {
      return errorPage(ctx, err);
    }
  },

  // The daily clean-up (the Cron Trigger in wrangler.toml, production only).
  // An error is left to surface, so Cloudflare shows the run as failed.
  async scheduled(controller, env) {
    console.log(JSON.stringify({ event: "clean_up", ...(await cleanUp(env)) }));
  },
};

async function respond(ctx) {
  const { request, env, url } = ctx;
  const path = url.pathname.replace(/\/+$/, "") || "/";
  const method = request.method;

  if (path === "/api/health") return Response.json(await health(env));

  const route = matchRoute(method, path);
  if (!route) return env.ASSETS.fetch(request);

  if (method === "POST" && !isSameOrigin(request)) {
    return html("Forbidden", { status: 403 });
  }
  // Routes marked noSession look up the member themselves, only if needed
  // (a public image or sharing card doesn't depend on who asks).
  ctx.member = route.noSession ? null : await currentMember(request, env);
  ctx.params = route.params;

  if (route.auth && !ctx.member) {
    return route.api ? Response.json({ error: "Log in first." }, { status: 401 }) : redirect("/login");
  }
  if (route.admin && ctx.member.role !== "admin") {
    return page(ctx, "Not allowed", views.messagePage({ heading: "Not allowed", text: "Only administrators can see this page." }), 403);
  }
  if (route.staff && ctx.member.role !== "admin" && ctx.member.role !== "moderator") {
    return page(ctx, "Not allowed", views.messagePage({ heading: "Not allowed", text: "Only moderators and administrators can see this page." }), 403);
  }
  return route.handler(ctx);
}

// Something broke while answering. The error goes to the logs (without the
// request's form data); the member gets a page with a way to tell us.
async function errorPage(ctx, err) {
  console.error(JSON.stringify({ event: "unhandled_error", path: ctx.url.pathname, error: String(err?.stack ?? err).slice(0, 2000) }));
  const body = views.messagePage({
    heading: "Something went wrong",
    text: "Sorry: that didn't work. Please try again in a moment.",
    link: ctx.member ? { href: `/feedback?from=${encodeURIComponent(ctx.url.pathname)}`, label: "Tell us what happened" } : null,
  });
  try {
    return await page(ctx, "Something went wrong", body, 500);
  } catch {
    return html(`<!doctype html><title>Something went wrong</title><h1>Something went wrong</h1><p>Please try again in a moment.</p>`, { status: 500 });
  }
}

// ---- Routing ---------------------------------------------------------------

const ROUTES = [
  ["GET", "/login", showLogin],
  ["POST", "/login", requestLoginCode],
  ["POST", "/login/verify", verifyCode],
  ["POST", "/logout", logout],
  ["POST", "/logout/all", logoutEverywhere, { auth: true }],
  ["GET", "/join/:token", showJoin],
  ["POST", "/join/:token", requestJoinCode],
  ["GET", "/me", showProfile, { auth: true }],
  ["POST", "/me", saveProfile, { auth: true }],
  ["GET", "/admin", () => redirect("/admin/invites"), { auth: true, admin: true }],
  ["GET", "/admin/invites", showInvites, { auth: true, admin: true }],
  ["POST", "/admin/invites", createInvite, { auth: true, admin: true }],
  ["POST", "/admin/invites/:id/revoke", revokeInvite, { auth: true, admin: true }],
  ["GET", "/admin/members", showMembers, { auth: true, admin: true }],
  ["POST", "/admin/members/:id/role", changeRole, { auth: true, admin: true }],
  ["GET", "/admin/settings", showSettings, { auth: true, admin: true }],
  ["POST", "/admin/settings", saveSettings, { auth: true, admin: true }],
  ["POST", "/admin/clean-up", runCleanUp, { auth: true, admin: true }],
  ...catalogRoutes,
  ...imageRoutes,
  ...memberRoutes,
  ...homeRoutes,
  ...moderationRoutes,
  ...privacyRoutes,
  ...ogRoutes,
  ...feedbackRoutes,
];

function matchRoute(method, path) {
  for (const [m, pattern, handler, opts = {}] of ROUTES) {
    if (m !== method) continue;
    const keys = [];
    const re = new RegExp(`^${pattern.replace(/:(\w+)/g, (_, k) => (keys.push(k), "([^/]+)"))}$`);
    const match = path.match(re);
    if (match) {
      try {
        const params = Object.fromEntries(keys.map((k, i) => [k, decodeURIComponent(match[i + 1])]));
        return { handler, params, ...opts };
      } catch {
        // A broken address, such as a link cut off inside "%C3%A9".
        return { handler: (ctx) => notFound(ctx), params: {} };
      }
    }
  }
  return null;
}

// ---- Health ----------------------------------------------------------------

// Reports the environment and whether the database answers. Outside
// production it also reports how many members there are, so a reviewer can
// see in a Preview that migrations and seed data were applied.
async function health(env) {
  const environment = env.ENVIRONMENT ?? "unknown";
  const body = { ok: true, environment, database: "unavailable" };
  if (!env.DB) return { ...body, ok: false };
  try {
    const row = await env.DB.prepare("SELECT count(*) AS members FROM members").first();
    body.database = "ok";
    if (environment !== "production") body.members = row.members;
  } catch {
    body.ok = false;
  }
  return body;
}

// ---- Log in ----------------------------------------------------------------

function showLogin(ctx) {
  if (ctx.member) return redirect("/me");
  return page(ctx, "Log in", views.loginPage({}));
}

async function requestLoginCode(ctx) {
  const { env } = ctx;
  const data = await form(ctx.request);
  const email = normaliseEmail(data.email);
  if (!email) return page(ctx, "Log in", views.loginPage({ error: "Enter a valid email address.", email: data.email }), 400);

  // The response is the same whether or not the address belongs to a member,
  // and whether or not they have used up their codes for the hour, so the
  // page can't be used to find out who is a member.
  let previewCode = null;
  const member = await env.DB.prepare("SELECT * FROM members WHERE email = ?").bind(email).first();
  if (member && isActive(member)) {
    const code = await issueCode(env, { email, purpose: "login" });
    const result = code ? await sendCode(env, { to: email, code, purpose: "login" }) : null;
    if (result && !result.sent) previewCode = code;
  }
  return page(ctx, "Check your email", views.codePage({ email, previewCode }));
}

async function verifyCode(ctx) {
  const { env } = ctx;
  const data = await form(ctx.request);
  const email = normaliseEmail(data.email);
  if (!email) return redirect("/login");

  const result = await checkCode(env, email, data.code);
  if (result.error) return page(ctx, "Check your email", views.codePage({ email, error: result.error }), 400);

  if (result.purpose === "join") return completeJoin(ctx, result);

  const member = await env.DB.prepare("SELECT * FROM members WHERE email = ?").bind(email).first();
  if (!member || !isActive(member)) return redirect("/login");
  return redirect("/me", { "Set-Cookie": await createSession(env, member.id) });
}

async function logout(ctx) {
  const token = ctx.member?.session_hash;
  if (token) await endSession(ctx.env, token);
  return redirect("/", { "Set-Cookie": clearSessionCookie() });
}

async function logoutEverywhere(ctx) {
  await endAllSessions(ctx.env, ctx.member.id);
  return redirect("/", { "Set-Cookie": clearSessionCookie() });
}

// ---- Join from an invite ---------------------------------------------------

async function openInvite(env, token) {
  const invite = await env.DB.prepare(
    `SELECT i.*, m.display_name AS inviter_name FROM invites i JOIN members m ON m.id = i.created_by
      WHERE i.token_hash = ?`,
  )
    .bind(await sha256(token))
    .first();
  if (!invite || invite.used_at || invite.revoked_at || invite.expires_at <= nowIso()) return null;
  return invite;
}

const inviteGone = (ctx) =>
  page(
    ctx,
    "Invite not valid",
    views.messagePage({
      heading: "This invite link doesn't work",
      text: "It may have been used already, withdrawn, or expired. Ask the person who invited you for a new one.",
    }),
    404,
  );

async function showJoin(ctx) {
  if (ctx.member) {
    return page(ctx, "Already a member", views.messagePage({ heading: "You're already a member", text: "This invite is for someone new.", link: { href: "/me", label: "Go to your profile" } }));
  }
  const invite = await openInvite(ctx.env, ctx.params.token);
  if (!invite) return inviteGone(ctx);
  return page(ctx, "Join", views.joinPage({ token: ctx.params.token, inviterName: invite.inviter_name }));
}

async function requestJoinCode(ctx) {
  const { env } = ctx;
  const { token } = ctx.params;
  const invite = await openInvite(env, token);
  if (!invite) return inviteGone(ctx);

  const data = await form(ctx.request);
  const email = normaliseEmail(data.email);
  const displayName = cleanName(data.display_name);
  const again = (error) =>
    page(ctx, "Join", views.joinPage({ token, inviterName: invite.inviter_name, error, email: data.email, displayName: data.display_name }), 400);
  if (!displayName) return again("Choose a display name of up to 50 characters.");
  if (!email) return again("Enter a valid email address.");

  const existing = await env.DB.prepare("SELECT id FROM members WHERE email = ?").bind(email).first();
  if (existing) {
    return page(ctx, "Already a member", views.messagePage({ heading: "You already have an account", text: "That email address already belongs to a member, so this invite isn't needed.", link: { href: "/login", label: "Log in" } }));
  }

  const code = await issueCode(env, { email, purpose: "join", inviteId: invite.id, displayName });
  if (!code) return again("Too many codes requested for this address. Try again in an hour.");
  const result = await sendCode(env, { to: email, code, purpose: "join" });
  return page(ctx, "Check your email", views.codePage({ email, previewCode: result.sent ? null : code }));
}

// The code proved the email address: create the member and use up the
// invite in one batch, so an invite can never create two members.
async function completeJoin(ctx, codeRow) {
  const { env } = ctx;
  const memberId = newId();
  const now = nowIso();
  const [inserted] = await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO members (id, email, display_name, invited_by)
       SELECT ?, ?, ?, created_by FROM invites
        WHERE id = ? AND used_at IS NULL AND revoked_at IS NULL AND expires_at > ?
          AND NOT EXISTS (SELECT 1 FROM members WHERE email = ?)`,
    ).bind(memberId, codeRow.email, codeRow.display_name, codeRow.invite_id, now, codeRow.email),
    env.DB.prepare(
      `UPDATE invites SET used_by = ?, used_at = ?
        WHERE id = ? AND used_at IS NULL AND EXISTS (SELECT 1 FROM members WHERE id = ?)`,
    ).bind(memberId, now, codeRow.invite_id, memberId),
  ]);
  if (!inserted.meta.changes) return inviteGone(ctx);
  return redirect("/me?welcome=1", { "Set-Cookie": await createSession(env, memberId) });
}

// ---- Profile ---------------------------------------------------------------

function cleanName(value) {
  const name = String(value ?? "").replace(/\s+/g, " ").trim();
  return name.length >= 1 && name.length <= 50 ? name : null;
}

async function showProfile(ctx) {
  const welcome = ctx.url.searchParams.has("welcome");
  const q = ctx.url.searchParams;
  const photoMessages = {
    approved: "Photo updated.",
    pending: "Photo uploaded. It will appear once a moderator has approved it.",
    removed: "Photo removed.",
  };
  const photo = await loadImage(ctx.env, ctx.member.photo_id);
  const body = (welcome ? `<p class="notice">Welcome, ${escape(ctx.member.display_name)}. You're in.</p>` : "") +
    views.profilePage({
      member: ctx.member,
      saved: q.has("saved"),
      photo,
      photoMessage: photoMessages[q.get("photo")] ?? null,
    });
  return page(ctx, "Your profile", body);
}

async function saveProfile(ctx) {
  const data = await form(ctx.request);
  const displayName = cleanName(data.display_name);
  const bio = (data.bio ?? "").slice(0, 300) || null;
  if (!displayName) {
    return page(ctx, "Your profile", views.profilePage({ member: { ...ctx.member, bio }, error: "Choose a display name of up to 50 characters." }), 400);
  }
  await ctx.env.DB.prepare("UPDATE members SET display_name = ?, bio = ? WHERE id = ?").bind(displayName, bio, ctx.member.id).run();
  return redirect("/me?saved=1");
}

// ---- Admin: invites --------------------------------------------------------

async function listInvites(env) {
  const { results } = await env.DB.prepare(
    `SELECT i.*, c.display_name AS created_by_name, u.display_name AS used_by_name
       FROM invites i JOIN members c ON c.id = i.created_by LEFT JOIN members u ON u.id = i.used_by
      ORDER BY i.created_at DESC LIMIT 100`,
  ).all();
  return results;
}

async function showInvites(ctx) {
  return page(ctx, "Invites", views.invitesPage({ invites: await listInvites(ctx.env) }));
}

async function createInvite(ctx) {
  const { env } = ctx;
  const data = await form(ctx.request);
  const token = randomToken(24);
  await env.DB.prepare("INSERT INTO invites (id, token_hash, created_by, note, expires_at) VALUES (?, ?, ?, ?, ?)")
    .bind(newId(), await sha256(token), ctx.member.id, (data.note ?? "").slice(0, 100) || null, nowIso(INVITE_DAYS * 24 * 60 * 60 * 1000))
    .run();
  return page(ctx, "Invites", views.invitesPage({ invites: await listInvites(env), newLink: `/join/${token}`, origin: ctx.url.origin }));
}

async function revokeInvite(ctx) {
  await ctx.env.DB.prepare("UPDATE invites SET revoked_at = ? WHERE id = ? AND used_at IS NULL AND revoked_at IS NULL")
    .bind(nowIso(), ctx.params.id)
    .run();
  return redirect("/admin/invites");
}

// ---- Admin: members --------------------------------------------------------

async function listMembers(env) {
  const { results } = await env.DB.prepare(
    `SELECT m.*, i.display_name AS invited_by_name FROM members m LEFT JOIN members i ON i.id = m.invited_by
      WHERE m.deleted_at IS NULL ORDER BY m.created_at`,
  ).all();
  return results;
}

async function showMembers(ctx) {
  return page(ctx, "Members", views.membersPage({ members: await listMembers(ctx.env), me: ctx.member }));
}

async function changeRole(ctx) {
  const { role } = await form(ctx.request);
  if (!ROLES.includes(role) || ctx.params.id === ctx.member.id) {
    return page(ctx, "Members", views.membersPage({ members: await listMembers(ctx.env), me: ctx.member, error: "That role change isn't allowed." }), 400);
  }
  const target = await ctx.env.DB.prepare("SELECT role FROM members WHERE id = ?").bind(ctx.params.id).first();
  if (!target) return redirect("/admin/members");
  if (target.role === role) return redirect("/admin/members");
  await ctx.env.DB.batch([
    ctx.env.DB.prepare("UPDATE members SET role = ? WHERE id = ?").bind(role, ctx.params.id),
    logStatement(ctx.env, ctx.member, { action: "role_changed", targetType: "member", targetId: ctx.params.id, memberId: ctx.params.id, details: { from: target.role, to: role } }),
  ]);
  return redirect("/admin/members");
}

// ---- Admin: settings -------------------------------------------------------

const SETTINGS = {
  new_member_period_days: { min: 0, max: 365 },
  new_member_daily_posts: { min: 0, max: 100 },
};

async function readSettings(env) {
  const { results } = await env.DB.prepare("SELECT key, value FROM settings").all();
  return Object.fromEntries(results.map((r) => [r.key, r.value]));
}

async function showSettings(ctx) {
  return page(ctx, "Settings", views.settingsPage({ settings: await readSettings(ctx.env), saved: ctx.url.searchParams.has("saved") }));
}

async function saveSettings(ctx) {
  const data = await form(ctx.request);
  const updates = [];
  for (const [key, { min, max }] of Object.entries(SETTINGS)) {
    const n = Number(data[key]);
    if (!Number.isInteger(n) || n < min || n > max) {
      return page(ctx, "Settings", views.settingsPage({ settings: { ...(await readSettings(ctx.env)), ...data }, error: "Enter whole numbers within the allowed range." }), 400);
    }
    updates.push(
      ctx.env.DB.prepare("UPDATE settings SET value = ?, updated_at = ? WHERE key = ?").bind(String(n), nowIso(), key),
    );
  }
  await ctx.env.DB.batch(updates);
  return redirect("/admin/settings?saved=1");
}

async function runCleanUp(ctx) {
  const cleaned = await cleanUp(ctx.env);
  return page(ctx, "Settings", views.settingsPage({ settings: await readSettings(ctx.env), cleaned }));
}
