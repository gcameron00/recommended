// The privacy page, "Your data", and deleting an account.

import { escape as e } from "./lib/http.js";
import { SITE_NAME } from "./email.js";
import { DAILY_LIMIT } from "./feedback.js";

// Who is responsible for the site's data (Swiss data protection law and the
// GDPR ask for a real name and a way to reach them), and where to write.
// Both addresses are forwarded by Email Routing on goodshout.club.
export const OPERATOR = "Graham Cameron";
export const PRIVACY_EMAIL = "privacy@goodshout.club";
export const SECURITY_EMAIL = "security@goodshout.club";

const notice = (text, kind = "info") => (text ? `<p class="notice ${kind}">${e(text)}</p>` : "");

// Public. Plain words about what the site keeps, why, where, and for how
// long. Keep it in step with docs/plan.md ("Decisions made") when anything
// it describes changes.
export function privacyPage({ member = null }) {
  return `<article class="prose">
<h1>Privacy</h1>
<p class="lede">${SITE_NAME} keeps as little about you as it can, never sells it, shows no ads and doesn't track what you look at.</p>

<h2>Who runs ${SITE_NAME}</h2>
<p>${SITE_NAME} is run by ${OPERATOR}, in Switzerland, who is responsible for your data. Questions about it, or anything on this page: <a href="mailto:${PRIVACY_EMAIL}">${PRIVACY_EMAIL}</a>.</p>

<h2>If you're just looking</h2>
<p>You can browse without an account. We set no cookies, run no analytics and keep no profile of visitors. Like any website, the server sees your network address and browser details with each request: Cloudflare, which runs the site, keeps a technical log of requests for 7 days so we can find faults, and then it's deleted.</p>
<p>On pages with a map, your browser loads the map pictures directly from OpenStreetMap, which sees your network address as it would on its own site (<a href="https://osmfoundation.org/wiki/Privacy_Policy">its privacy policy</a>).</p>

<h2>If you're a member</h2>
<p>We keep:</p>
<ul>
  <li><strong>Your email address</strong>, to send you login codes. It's never shown to anyone and never used for anything else.</li>
  <li><strong>Your display name, photo and "about you"</strong>, which are public on your page.</li>
  <li><strong>What you post</strong>: things you add, your recommendations and notes, comments, your top 5 and suggestions for lists. Recommendations and comments are public and named: that's what makes recommendations from people you trust work.</li>
  <li><strong>Private lists</strong>: what you've saved for later and who you follow. Only you see them. Nobody is told when you follow them.</li>
  <li><strong>Logins</strong>: when you last logged in, and each device you're logged in on (when it was last used and when the login ends).</li>
  <li><strong>Login codes</strong>: each code we email, with the address it went to, for up to two days. If you start joining but don't finish, the name and address you entered go at the same time.</li>
  <li><strong>Who invited you</strong>, and any invites you send (with the note you added).</li>
  <li><strong>Reports</strong> you make about content. The person reported is never told who made a report.</li>
  <li><strong>Moderation</strong>: moderators' and administrators' actions are kept in a log, which administrators can read.</li>
  <li><strong>When you sent feedback</strong>, for up to two days, so we can limit how often (see <a href="#feedback">Feedback</a>).</li>
  <li><strong>When you filled in the form from a link or uploaded an image</strong>, for up to two days, so we can limit how often. We don't keep which link it was.</li>
</ul>
<p>We don't record what you view, and we don't build a profile of you for advertising or anyone else.</p>

<h2>Cookies and storage</h2>
<p>One cookie, set only when you log in: <code>__Host-session</code>, which keeps you logged in for 30 days. It's sent only to this site and can't be read by scripts. Logging out removes it.</p>
<p>If you fold the sidebar, that choice is remembered in your browser's local storage on that device. It's never sent to us.</p>

<h2>Who else handles it</h2>
<ul>
  <li><strong>Cloudflare</strong> runs the site, its database (stored in Western Europe), the image store (kept in the EU) and the emails with your login codes.</li>
  <li><strong>Automatic checks.</strong> Uploaded images, and the text of pages you ask us to fill an item in from, are checked by AI models running on Cloudflare (Workers AI), which keeps none of it. Nothing about you is sent with them.</li>
  <li><strong>Addresses, shows, books and films.</strong> To place an address on the map we ask OpenStreetMap, to fill in a TV series we ask TVmaze, to fill in a book from an Amazon link we ask Open Library, and to fill in a film from a Letterboxd link we ask Wikipedia. The site asks them itself, so they see only the address, title or book number (ISBN), never who you are.</li>
</ul>
<p>Images have hidden details, such as where a photo was taken, removed before they're stored.</p>

<h2>Your rights</h2>
<p>Under Swiss data protection law and the GDPR, you can see, correct, take a copy of, and delete your data. As a member you can do all of that yourself:</p>
<ul>
  <li><a href="/me/data">Your data</a> shows what we hold about you, where to change it, and lets you download all of it.</li>
  <li>From the same page you can delete your account. It happens straight away and can't be undone.</li>
</ul>
<p>For anything you can't do yourself, or to ask what we hold if you're not a member, write to <a href="mailto:${PRIVACY_EMAIL}">${PRIVACY_EMAIL}</a>.</p>
<p>If you're unhappy with how we handle your data, you can complain to the Swiss Federal Data Protection and Information Commissioner (FDPIC), or the data protection authority where you live.</p>

<h2 id="feedback">Feedback</h2>
<p>When you <a href="/feedback">send feedback</a>, it goes to the people who build ${SITE_NAME}, with what it's about, the page you came from (without anything after a <code>?</code>), your browser, screen size and language. It doesn't carry your name or email address: instead it carries a code worked out from your account, which lets us see that several messages came from the same person, but not who.</p>
<p>Feedback is kept in a separate system, behind a login, that only the site's developers can use. A summary of it may become a public issue on GitHub, where the site's code lives, written without names or contact details. The developers may use AI tools to help sort, summarise and translate feedback. Please don't put personal details in your feedback. We don't reply to feedback individually.</p>
<p>How long we keep it: your words are deleted 5 weeks after we've dealt with your feedback. If we hold on to an idea for later, we keep them for up to 6 months; anything we haven't dealt with after 3 months is deleted too. Your browser details and the code linking your messages go at the same time. What stays is a short note of what we decided and the summary, without your words. Deleted feedback is gone from backups within 30 days after that.</p>
<p>As the feedback doesn't say who sent it, deleting your account doesn't remove feedback you've already sent: it's deleted on the schedule above.</p>
<p>This site keeps only the times you sent feedback, for up to two days, to limit it to ${DAILY_LIMIT} a day.</p>

<h2 id="security">Reporting a security problem</h2>
<p>If you find a security problem with the site, please tell us at <a href="mailto:${SECURITY_EMAIL}">${SECURITY_EMAIL}</a> before telling anyone else, and give us a reasonable time to fix it. Please don't access other people's data or disrupt the site while looking. (This is also in <a href="/.well-known/security.txt">security.txt</a>.)</p>
${member ? "" : `<p class="muted">Members: <a href="/login">log in</a> to see your data.</p>`}
</article>`;
}

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function dataPage({ member, summary: s }) {
  const row = (label, value, link) => `<tr><th scope="row">${label}</th><td>${value}${link ? `<br><span class="small">${link}</span>` : ""}</td></tr>`;
  const own = `/members/${e(encodeURIComponent(member.id))}`;
  return `<h1>Your data</h1>
<p>Everything ${SITE_NAME} holds about you, and where to change it. See <a href="/privacy">Privacy</a> for why we keep it and who handles it.</p>
<div class="table-wrap"><table class="data-table">
<thead><tr><th scope="col">What</th><th scope="col">We hold</th></tr></thead>
<tbody>
${row("Email address", `<span class="email">${e(member.email)}</span> <span class="muted">(private)</span>`, '<span class="muted">To change it, ask an administrator</span>')}
${row("Display name and about you", e(member.display_name), '<a href="/me">Edit profile</a>')}
${row("Photo", member.photo_id ? "Yes" : "None", '<a href="/me">Edit profile</a>')}
${row("Recommendations", plural(s.recommendations, "recommendation"), `<a href="${own}">Your page</a>`)}
${row("Things you added", plural(s.itemsAdded, "thing"), `<a href="${own}">Your page</a>`)}
${row("Comments", plural(s.comments, "comment"), '<span class="muted">On each item</span>')}
${row("Top 5 picks", plural(s.picks, "pick"), '<a href="/my-top-5">My top 5</a>')}
${row("Saved for later <span class=\"muted\">(private)</span>", plural(s.saves, "item"), '<a href="/saved">Saved</a>')}
${row("People you follow <span class=\"muted\">(private)</span>", plural(s.following, "person", "people"), '<a href="/following">Following</a>')}
${row("Images you uploaded", plural(s.images, "image"), '<span class="muted">On each item</span>')}
${row("Reports you made", plural(s.reports, "report"), "")}
${row("Invites you sent", plural(s.invites, "invite"), "")}
${row("Logged in on", plural(s.sessions, "device"), '<a href="/me#logout">Log out everywhere</a>')}
</tbody></table></div>

<h2>Download your data</h2>
<p>A copy of all of it in one file (JSON), which you can keep or take elsewhere.</p>
<p><a class="button secondary" href="/me/export" download>Download your data</a></p>

<h2>Delete your account</h2>
<p>Deletes your profile, recommendations, comments and lists for good. <a href="/me/delete">What gets deleted</a></p>`;
}

export function deletePage({ member, error = null, blocked = null }) {
  return `<h1>Delete your account</h1>
${notice(error, "error")}
<p>Deleting your account is immediate and can't be undone. We'll delete:</p>
<ul>
  <li>your email address, display name, photo and "about you", and your public page;</li>
  <li>your recommendations and notes, comments and top 5 picks;</li>
  <li>what you saved for later, who you follow, and who follows you;</li>
  <li>your logins, reports you made that are still open, and invites you sent that haven't been used.</li>
</ul>
<p>Things you added stay on the site for others, credited to "a former member", with their pictures. Moderators' records (closed reports and the moderation log) are kept, without your name or email.</p>
<p>You may want to <a href="/me/export" download>download your data</a> first.</p>
${
  blocked
    ? notice(blocked, "error")
    : `<p>To make sure it's you, we'll email a code to <strong>${e(member.email)}</strong>.</p>
<form method="post" action="/me/delete"><button class="danger">Send me a code</button></form>`
}
<p><a href="/me/data">Keep my account</a></p>`;
}

export function deleteCodePage({ email, error = null, previewCode = null }) {
  const intro = previewCode
    ? `<p class="notice preview">Preview: no email was sent to this address. Your code is <strong class="code">${e(previewCode)}</strong></p>`
    : `<p>We've sent a 6-digit code to <strong>${e(email)}</strong>. It expires in 10 minutes.</p>`;
  return `<h1>Delete your account</h1>
${notice(error, "error")}
${intro}
<form method="post" action="/me/delete/confirm" class="stack">
  <label>Code <input name="code" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="one-time-code" required autofocus></label>
  <button class="danger">Delete my account for good</button>
</form>
<p><a href="/me/data">Keep my account</a></p>`;
}

export function deletedPage() {
  return `<h1>Your account has been deleted</h1>
<p>Thank you for your recommendations. You've been logged out, and everything listed has been deleted.</p>
<p><a href="/categories">Browse</a></p>`;
}
