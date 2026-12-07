// Server-rendered pages. Every dynamic value goes through escape().

import { escape as e } from "./lib/http.js";
import { SITE_NAME } from "./email.js";
import { figure, ACCEPT, IMAGE_HELP } from "./views-images.js";

const ROLE_LABELS = { member: "Member", moderator: "Moderator", admin: "Administrator" };

export function layout({ title, member = null, environment, body, head = "" }) {
  const nav = member
    ? `<nav class="nav">
        <a href="/categories">Browse</a>
        <a href="/search" aria-label="Search">Search</a>
        <a href="/items/new">Add</a>
        <a href="/saved">Saved</a>
        <a href="/me" title="${e(member.display_name)}">Profile</a>
        ${member.role !== "member" ? '<a href="/review/flags">Review</a>' : ""}
        ${member.role === "admin" ? '<a href="/admin">Admin</a>' : ""}
        <form method="post" action="/logout" class="inline"><button class="link">Log out</button></form>
      </nav>`
    : `<nav class="nav"><a href="/categories">Browse</a><a href="/login">Log in</a></nav>`;
  const banner =
    environment && environment !== "production"
      ? `<div class="env-banner">${e(environment)}: test data only</div>`
      : "";
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>${e(title)} · ${SITE_NAME}</title>
<link rel="icon" href="/assets/favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="/assets/css/styles.css">
${member ? '<script defer src="/assets/js/image-upload.js"></script>' : ""}
${head}
</head>
<body class="app">
${banner}
<header class="site-header">
  <a class="brand" href="/" aria-label="${SITE_NAME} home"><img src="/assets/favicon.svg" alt="" width="24" height="24"> <span class="brand-name">${SITE_NAME}</span></a>
  ${nav}
</header>
<main class="page">
${body}
</main>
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
<p class="muted">${SITE_NAME} is invite-only for now. New members join from an invite link.</p>`;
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
<p class="muted"><a href="/login">Use a different address or get a new code</a></p>`;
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
  <p class="muted">Your email address is never shown to other members.</p>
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
  <dt>Member since</dt><dd>${e(member.created_at.slice(0, 10))}</dd>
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
<h2>Sessions</h2>
<p>Logged in on another device you no longer use? Log out everywhere, including here.</p>
<form method="post" action="/logout/all"><button class="secondary">Log out everywhere</button></form>`;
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

export function settingsPage({ settings, saved, error }) {
  return `<h1>Admin</h1>${adminNav("/admin/settings")}
${saved ? notice("Saved.") : ""}${notice(error, "error")}
<h2>New-member limit</h2>
<p>New members can post (new recommendations, including adding items, and comments) only a few times a day for their first days.</p>
<form method="post" action="/admin/settings" class="stack">
  <label>Length of the new-member period, in days
    <input type="number" name="new_member_period_days" min="0" max="365" value="${e(settings.new_member_period_days)}" required></label>
  <label>Posts a day allowed during it
    <input type="number" name="new_member_daily_posts" min="0" max="100" value="${e(settings.new_member_daily_posts)}" required></label>
  <button>Save</button>
</form>`;
}
