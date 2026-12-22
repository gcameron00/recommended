// Server-rendered pages. Every dynamic value goes through escape().

import { escape as e } from "./lib/http.js";
import { SITE_NAME } from "./email.js";
import { CODES_PER_HOUR } from "./auth.js";
import { figure, ACCEPT, IMAGE_HELP } from "./views-images.js";
import { icon, categoryIcon, LOGO_MARK } from "./icons.js";
import { shortDate } from "./lib/dates.js";
import { hue } from "./views-cards.js";
import { IMAGE_DAYS } from "./cleanup.js";

const ROLE_LABELS = { member: "Member", moderator: "Moderator", admin: "Administrator" };

// Which section a path belongs to, for marking the current one in the
// navigation.
function sectionOf(path, member) {
  if (path === "/") return "home";
  if (path.startsWith("/categories") || path.startsWith("/search")) return "browse";
  if (path.startsWith("/items/new") || path.startsWith("/items/scan")) return "add";
  if (path.startsWith("/saved")) return "saved";
  if (path.startsWith("/best")) return "best";
  if (path.startsWith("/review")) return "review";
  if (path.startsWith("/admin")) return "admin";
  if (path === "/me" || path.startsWith("/me/") || path === "/following" || path === "/my-top-5") return "me";
  if (member && path === `/members/${member.id}`) return "me";
  if (path === "/login") return "login";
  return null;
}

// The site's frame. Computers: a sidebar with the main sections and a
// Recommend button. Tablets: the same as a narrow icon rail. Phones: a top
// bar with the logo, search and your photo, and a tab bar at the bottom with
// Recommend in the middle. Review and Admin appear for those roles; Log out
// is on your own profile page and its settings. The top bar's search is left off the home and
// search pages, which have their own.
export function layout({ title, member = null, environment, body, head = "", path = "/", categories = [] }) {
  const current = sectionOf(path, member);
  const here = (id) => (id === current ? ' aria-current="page"' : "");
  // On a category's page, the sidebar marks the category rather than Browse.
  const inCategory = categories.find((c) => path === `/categories/${c.id}`)?.id ?? null;
  const sideHere = (id) => (inCategory && id === "browse" ? "" : here(id));
  const year = new Date().getUTCFullYear();
  const links = member
    ? [
        ["home", "/", "Home", "home"],
        ["browse", "/categories", "Browse", "browse"],
        ["saved", "/saved", "Saved", "bookmark"],
        ["best", `/best/${year}`, `Best of ${year}`, "trophy"],
        ["me", `/members/${encodeURIComponent(member.id)}`, "Profile", "user"],
      ]
    : [
        ["browse", "/categories", "Browse", "browse"],
        ["best", `/best/${year}`, `Best of ${year}`, "trophy"],
        ["login", "/login", "Log in", "login"],
      ];
  const roleLinks = member
    ? [
        ...(member.role !== "member" ? [["review", "/review/flags", "Review", "shield"]] : []),
        ...(member.role === "admin" ? [["admin", "/admin", "Admin", "settings"]] : []),
      ]
    : [];
  const sideLink = ([id, href, label, ic]) => `<a href="${href}"${sideHere(id)}>${icon(ic)}<span>${e(label)}</span></a>`;
  const catLinks = categories
    .map(
      (c) =>
        `<a href="/categories/${e(c.id)}"${c.id === inCategory ? ' aria-current="page"' : ""}>${icon(categoryIcon(c))}<span>${e(c.name)}</span><em>${c.item_count}</em></a>`,
    )
    .join("");
  const side = `<aside class="side" id="side" aria-label="Main">
  <a class="logo" href="/">${LOGO_MARK}<span class="logo-word">${SITE_NAME}</span></a>
  <nav class="side-nav" aria-label="Main">${links.map(sideLink).join("")}</nav>
  ${catLinks ? `<p class="side-label side-cats-label">Categories</p><nav class="side-nav side-cats" aria-label="Categories">${catLinks}</nav>` : ""}
  ${roleLinks.length ? `<p class="side-label">Looking after the site</p><nav class="side-nav" aria-label="Moderation">${roleLinks.map(sideLink).join("")}</nav>` : ""}
  ${member ? `<a class="button accent side-add" href="/items/new"${here("add")}>${icon("plus")}<span>Recommend</span></a>` : ""}
  <button type="button" class="side-toggle${member ? "" : " alone"}" aria-controls="side" aria-expanded="true" data-side-toggle hidden>${icon("collapse")}<span>Collapse</span></button>
</aside>`;
  const me = member
    ? `<a class="top-me" href="/members/${e(encodeURIComponent(member.id))}" aria-label="Your profile" title="${e(member.display_name)}"><span class="avatar avatar-initial ${hue(member.id)}" aria-hidden="true">${e((member.display_name.trim()[0] ?? "?").toUpperCase())}</span></a>`
    : `<a class="button top-login" href="/login">Log in</a>`;
  const top = `<header class="top">
  <a class="logo top-logo" href="/">${LOGO_MARK}<span class="logo-word">${SITE_NAME}</span></a>
  ${
    path === "/" || path === "/categories" || path.startsWith("/search")
      ? '<span class="top-spacer"></span>'
      : `<form class="top-search" method="get" action="/search" role="search"><label class="vh" for="top-q">Search</label>${icon("search")}<input id="top-q" type="search" name="q" placeholder="Search by name" maxlength="100"></form>`
  }
  <a class="top-icon top-search-link" href="/search" aria-label="Search">${icon("search")}</a>
  ${roleLinks.map(([id, href, label, ic]) => `<a class="top-icon top-role" href="${href}" aria-label="${label}"${here(id)}>${icon(ic)}</a>`).join("")}
  ${me}
</header>`;
  const tabs = member
    ? [
        ["home", "/", "Home", "home"],
        ["browse", "/categories", "Browse", "browse"],
        ["add", "/items/new", "Recommend", "plus"],
        ["saved", "/saved", "Saved", "bookmark"],
        ["me", `/members/${encodeURIComponent(member.id)}`, "Me", "user"],
      ]
    : [
        ["browse", "/categories", "Browse", "browse"],
        ["best", `/best/${year}`, "Best of", "trophy"],
        ["login", "/login", "Log in", "login"],
      ];
  const tabbar = `<nav class="tabbar${member ? "" : " visitor"}" aria-label="Main">${tabs
    .map(([id, href, label, ic]) => `<a${id === "add" ? ' class="tab-add"' : ""} href="${href}"${here(id)}>${icon(ic)}<span>${e(label)}</span></a>`)
    .join("")}</nav>`;
  const banner =
    environment && environment !== "production"
      ? `<div class="env-banner">${e(environment)}: test data only</div>`
      : "";
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="color-scheme" content="light dark">
<title>${e(title)} · ${SITE_NAME}</title>
<link rel="icon" href="/assets/favicon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="manifest" href="/manifest.webmanifest">
<meta name="apple-mobile-web-app-title" content="${SITE_NAME}">
<meta name="theme-color" content="#f5f5f2" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#0c0c0d" media="(prefers-color-scheme: dark)">
<link rel="stylesheet" href="/assets/css/styles.css">
<script src="/assets/js/side.js"></script>
${member ? '<script defer src="/assets/js/image-upload.js"></script>' : ""}
${head}
</head>
<body class="app">
<a class="skip" href="#main">Skip to content</a>
${banner}
<div class="shell">
${side}
<div class="content">
${top}
<main id="main" class="page">
${body}
</main>
<footer class="page-foot"><a href="/privacy">Privacy</a>${member && path !== "/feedback" ? ` · <a href="/feedback?from=${e(encodeURIComponent(path))}">Send feedback</a>` : ""} · No ads, no tracking</footer>
</div>
</div>
${tabbar}
</body>
</html>`;
}

const notice = (text, kind = "info") => (text ? `<p class="notice ${kind}">${e(text)}</p>` : "");

export function loginPage({ error, email = "" }) {
  return `<h1>Log in</h1>
${notice(error, "error")}
<p>Enter your email address and we'll send you a one-time code.</p>
<form method="post" action="/login" class="stack">
  <label>Email address <input type="email" name="email" value="${e(email)}" autocomplete="email" required autofocus></label>
  <button>Send me a code</button>
</form>
<p class="muted">${SITE_NAME} is invite-only for now. New members join from an invite link.</p>
<p class="muted small">Logging in sets one cookie, to keep you logged in. <a href="/privacy">Privacy</a></p>`;
}

// The "enter your code" page, after login or joining. In a Preview, when the
// email could not be sent to this address, the code is shown here instead.
export function codePage({ email, error, previewCode }) {
  const intro = previewCode
    ? `<p class="notice preview">Preview: no email was sent to this address. Your code is <strong class="code">${e(previewCode)}</strong></p>`
    : `<p>If <strong>${e(email)}</strong> belongs to a member, we've sent a 6-digit code to it. It expires in 10 minutes.</p>`;
  return `<h1>Check your email</h1>
${notice(error, "error")}
${intro}
<form method="post" action="/login/verify" class="stack">
  <input type="hidden" name="email" value="${e(email)}">
  <label>Code <input name="code" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="one-time-code" required autofocus></label>
  <button>Log in</button>
</form>
<p class="muted"><a href="/login">Use a different address or get a new code</a> (up to ${CODES_PER_HOUR} an hour)</p>`;
}

export function messagePage({ heading, text, link }) {
  return `<h1>${e(heading)}</h1><p>${e(text)}</p>${link ? `<p><a href="${e(link.href)}">${e(link.label)}</a></p>` : ""}`;
}

export function joinPage({ token, inviterName, error, email = "", displayName = "" }) {
  return `<h1>Join ${SITE_NAME}</h1>
${notice(error, "error")}
<p>${e(inviterName)} has invited you. Choose the name other members will see, and give your email address. We'll send a code to confirm it.</p>
<form method="post" action="/join/${e(token)}" class="stack">
  <label>Display name <input name="display_name" value="${e(displayName)}" maxlength="50" required autofocus></label>
  <label>Email address <input type="email" name="email" value="${e(email)}" autocomplete="email" required></label>
  <p class="muted">Your email address is never shown to other members. <a href="/privacy">Privacy</a></p>
  <button>Send me a code</button>
</form>`;
}

export function profilePage({ member, saved, error, photo = null, photoMessage = null, photoError = null }) {
  return `<h1>Your profile</h1>
${saved ? notice("Saved.") : ""}${notice(error, "error")}
<form method="post" action="/me" class="stack">
  <label>Display name <input name="display_name" value="${e(member.display_name)}" maxlength="50" required></label>
  <label><span class="label-text">About you <span class="muted">(optional)</span></span>
    <textarea name="bio" maxlength="300" rows="3">${e(member.bio)}</textarea></label>
  <button>Save</button>
</form>
<p class="muted small"><a href="/members/${e(member.id)}">See your public page</a>: your name, photo, about you and recommendations. Never your email.</p>
<p class="small"><a href="/following">People you follow</a> · <a href="/saved">Saved for later</a> · <a href="/my-top-5">My top 5 of the year</a></p>
<dl class="facts">
  <dt>Email</dt><dd>${e(member.email)} <span class="muted">(private)</span></dd>
  <dt>Role</dt><dd>${e(ROLE_LABELS[member.role])}</dd>
  <dt>Member since</dt><dd>${shortDate(member.created_at)}</dd>
</dl>
<h2>Photo</h2>
${notice(photoMessage)}${notice(photoError, "error")}
${figure(photo, member, { alt: `Photo of ${member.display_name}`, className: "profile-photo" })}
<form method="post" action="/me/photo" enctype="multipart/form-data" class="stack" data-image-field>
  <label><span class="label-text">${photo ? "Change your photo" : "Add a photo"} <span class="muted">(optional)</span></span>
    <span class="muted small">${e(IMAGE_HELP)} Hidden details such as where it was taken are removed.</span>
    <input type="file" name="photo" accept="${ACCEPT}" required data-image-input></label>
  <img class="thumb" alt="" data-image-preview hidden>
  <button>Upload</button>
</form>
${photo ? '<form method="post" action="/me/photo/remove"><button class="link">Remove your photo</button></form>' : ""}
<h2>Your data and privacy</h2>
<p><a href="/me/data">Your data</a>: see everything we hold about you, download it, or delete your account. <a href="/privacy">How we handle it</a>.</p>
<h2>Feedback</h2>
<p>Something not working, or an idea? <a href="/feedback?from=%2Fme">Send feedback</a> to the people who build ${SITE_NAME}.</p>
<h2 id="logout">Log out</h2>
<div class="row-buttons">
  <form method="post" action="/logout"><button class="secondary">Log out</button></form>
  <form method="post" action="/logout/all"><button class="secondary">Log out everywhere</button></form>
</div>
<p class="muted small">Log out everywhere if you're logged in on a device you no longer use. It logs you out here too.</p>`;
}

export function adminNav(current) {
  const link = (href, label) =>
    `<a href="${href}"${current === href ? ' aria-current="page"' : ""}>${label}</a>`;
  return `<nav class="tabs">${link("/admin/invites", "Invites")}${link("/admin/members", "Members")}${link("/admin/categories", "Categories")}${link("/admin/suggestions", "Suggestions")}${link("/admin/settings", "Settings")}${link("/admin/log", "Audit log")}</nav>`;
}

// Tabs across the review pages.
export function reviewNav(current, { flagCount = null, imageCount = null } = {}) {
  const link = (href, label, n) =>
    `<a href="${href}"${current === href ? ' aria-current="page"' : ""}>${label}${n ? ` (${n})` : ""}</a>`;
  return `<nav class="tabs">${link("/review/flags", "Reports", flagCount)}${link("/review/images", "Images", imageCount)}</nav>`;
}

export function invitesPage({ invites, newLink, origin }) {
  const rows = invites
    .map((i) => {
      const status = i.used_at
        ? `Used by ${e(i.used_by_name)}`
        : i.revoked_at
          ? "Revoked"
          : i.expires_at <= new Date().toISOString()
            ? "Expired"
            : `Open until ${e(i.expires_at.slice(0, 10))}`;
      const open = !i.used_at && !i.revoked_at && i.expires_at > new Date().toISOString();
      return `<tr><td>${e(i.note || "—")}</td><td>${e(i.created_by_name)}</td><td>${e(i.created_at.slice(0, 10))}</td><td>${status}</td>
        <td>${open ? `<form method="post" action="/admin/invites/${e(i.id)}/revoke"><button class="link">Revoke</button></form>` : ""}</td></tr>`;
    })
    .join("");
  return `<h1>Admin</h1>${adminNav("/admin/invites")}
<h2>New invite</h2>
${
  newLink
    ? `<p class="notice">Invite link created. Copy it now: it isn't shown again.</p>
<p><input class="copy" readonly value="${e(origin + newLink)}" aria-label="Invite link"></p>`
    : ""
}
<form method="post" action="/admin/invites" class="stack">
  <label><span class="label-text">Who is it for? <span class="muted">(a note for you, optional)</span></span><input name="note" maxlength="100"></label>
  <button>Create invite link</button>
</form>
<p class="muted">Each link works once and expires after 14 days.</p>
<h2>Invites</h2>
${invites.length ? `<div class="table-wrap"><table><thead><tr><th>For</th><th>Created by</th><th>Created</th><th>Status</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>` : "<p>No invites yet.</p>"}`;
}

export function membersPage({ members, me, error }) {
  const rows = members
    .map((m) => {
      const options = Object.entries(ROLE_LABELS)
        .map(([v, label]) => `<option value="${v}"${m.role === v ? " selected" : ""}>${label}</option>`)
        .join("");
      const roleCell =
        m.id === me.id
          ? e(ROLE_LABELS[m.role])
          : `<form method="post" action="/admin/members/${e(m.id)}/role" class="inline">
              <select name="role" aria-label="Role for ${e(m.display_name)}">${options}</select> <button class="link">Change</button></form>`;
      return `<tr><td>${e(m.display_name)}<br><span class="muted small">${e(m.email)}</span></td><td>${roleCell}</td>
        <td>${e(m.invited_by_name ?? "—")}<br><span class="muted small">joined ${e(m.created_at.slice(0, 10))}</span></td></tr>`;
    })
    .join("");
  return `<h1>Admin</h1>${adminNav("/admin/members")}
${notice(error, "error")}
<div class="table-wrap"><table><thead><tr><th>Member</th><th>Role</th><th>Invited by</th></tr></thead><tbody>${rows}</tbody></table></div>
<p class="muted">You can't change your own role, so the site always keeps at least one administrator.</p>`;
}

export function settingsPage({ settings, saved, error, cleaned = null }) {
  const n = (count, one) => `${count} ${one}${count === 1 ? "" : "s"}`;
  const result = cleaned
    ? `Clean-up done. Deleted: ${n(cleaned.codes, "login code")}, ${n(cleaned.sessions, "expired login")}, ${n(cleaned.images, "unused image")} and ${n(cleaned.times, "daily-limit record")}.`
    : "";
  return `<h1>Admin</h1>${adminNav("/admin/settings")}
${saved ? notice("Saved.") : ""}${notice(error, "error")}${notice(result)}
<h2>New-member limit</h2>
<p>New members can post (new recommendations, including adding items, and comments) only a few times a day for their first days.</p>
<form method="post" action="/admin/settings" class="stack">
  <label>Length of the new-member period, in days
    <input type="number" name="new_member_period_days" min="0" max="365" value="${e(settings.new_member_period_days)}" required></label>
  <label>Posts a day allowed during it
    <input type="number" name="new_member_daily_posts" min="0" max="100" value="${e(settings.new_member_daily_posts)}" required></label>
  <button>Save</button>
</form>
<h2>Clean-up</h2>
<p>Once a day the site deletes what it no longer needs: login codes a day after they expire, logins that have ended, pictures left over for ${IMAGE_DAYS} days from forms nobody sent, and the times kept for daily limits. You can also run it now.</p>
<form method="post" action="/admin/clean-up">
  <button class="secondary">Run the clean-up now</button>
</form>`;
}
