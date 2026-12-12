// Pages for moderation: the report form, the review queue of reports, and
// the audit log.

import { escape as e } from "./lib/http.js";
import { REASONS, REASONS_FOR, NOTE_MAX, ACTIONS } from "./moderation.js";
import { adminNav, reviewNav } from "./views.js";

const NOUN = { item: "item", recommendation: "recommendation", comment: "comment", image: "image", member: "member" };
const notice = (text, kind = "info") => (text ? `<p class="notice ${kind}">${e(text)}</p>` : "");

function describe(t) {
  if (t.type === "item") return `the item <strong>${e(t.itemName)}</strong>`;
  const what = t.type === "comment" ? "a comment" : "a recommendation";
  return `${what} on <strong>${e(t.itemName)}</strong>`;
}

export function reportPage({ target, back, action = "", error = null, data = {}, closed = false }) {
  const quote = target.text ? `<blockquote class="quote">${e(target.text)}</blockquote>` : "";
  const reasons = REASONS_FOR[target.type]
    .map(
      (r) =>
        `<label class="check"><input type="radio" name="reason" value="${r}"${data.reason === r ? " checked" : ""} required> ${e(REASONS[r])}</label>`,
    )
    .join("");
  const formHtml = closed
    ? ""
    : `<form method="post" action="${e(action)}" class="stack">
  <fieldset class="plain"><legend>What's wrong?</legend><div class="checks">${reasons}</div></fieldset>
  <label for="report-note"><span class="label-text">Anything a moderator should know? <span class="muted">(optional)</span></span>
    <textarea id="report-note" name="note" rows="3" maxlength="${NOTE_MAX}" placeholder="For a duplicate, say which item it duplicates.">${e(data.note ?? "")}</textarea></label>
  <button>Send report</button>
</form>
<p class="muted small">Reports go to the site's moderators. The member who posted it isn't told who reported it.</p>`;
  return `<h1>Report ${e(NOUN[target.type])}</h1>
<p>You're reporting ${describe(target)}.</p>
${quote}
${notice(error, "error")}
${formHtml}
<p><a href="${e(back)}">Back</a></p>`;
}

export function reportedPage({ already, back }) {
  return `<h1>${already ? "Already reported" : "Thanks for reporting it"}</h1>
<p>${already ? "You've already reported this. A moderator will look at it." : "A moderator will look at it."}</p>
<p><a href="${e(back)}">Back</a></p>`;
}

export function flagQueuePage({ groups, imageCount, done, error, errorFor, draft, hrefFor }) {
  const cards = groups
    .map((g) => {
      const reports = g.flags
        .map((f) => `<li><strong>${e(REASONS[f.reason])}</strong> · ${e(f.by)}, ${e(f.at.slice(0, 10))}${f.note ? `<br><span class="note">${e(f.note)}</span>` : ""}</li>`)
        .join("");
      const what = g.type === "item" ? "Item" : g.type === "comment" ? "Comment" : "Recommendation";
      const content = g.stillThere
        ? `<a href="${e(hrefFor(g))}">${e(g.itemName ?? "(item gone)")}</a>${g.text ? `<blockquote class="quote">${e(g.text)}</blockquote>` : ""}`
        : `<span class="muted">No longer there: deleted or withdrawn by its author.</span>`;
      const isErr = errorFor === g.id;
      return `<li class="review-card flag-card" id="flag-${e(g.id)}">
  <div>
    <p><strong>${what}</strong> by <a href="/members/${e(g.authorId)}">${e(g.authorName)}</a>${g.categoryName ? ` · ${e(g.categoryName)}` : ""} · ${g.flags.length} ${g.flags.length === 1 ? "report" : "reports"}</p>
    <p>${content}</p>
    <ul class="flag-reports small">${reports}</ul>
    ${isErr ? notice(error, "error") : ""}
    <form method="post" class="stack" action="/review/flags/${e(g.id)}/resolve">
      <label><span class="label-text">Note <span class="muted">(needed to dismiss)</span></span>
        <textarea name="note" rows="2" maxlength="${NOTE_MAX}" placeholder="What you did, or why no action is needed">${isErr ? e(draft) : ""}</textarea></label>
      <div class="actions">
        <button>Resolved</button>
        <button class="secondary" formaction="/review/flags/${e(g.id)}/dismiss">Dismiss</button>
      </div>
    </form>
  </div>
</li>`;
    })
    .join("");
  const doneText = { dismissed: "Report dismissed.", resolved: "Report resolved." }[done];
  return `<h1>Review</h1>${reviewNav("/review/flags", { flagCount: groups.length, imageCount })}
${doneText ? notice(doneText) : ""}${!groups.some((g) => g.id === errorFor) ? notice(error, "error") : ""}
<p class="muted">Content members have reported. <strong>Resolved</strong>: you've dealt with it (for example, edited the item). <strong>Dismiss</strong>: no action needed; say why. Reports about your own content go to someone else. Everything you do here is recorded in the audit log.</p>
${cards ? `<ul class="review-list">${cards}</ul>` : "<p>Nothing reported. 🎉</p>"}`;
}

function logTarget(l) {
  if (l.target_type === "member") return `<a href="/members/${e(l.target_id)}">${e(l.member_name ?? l.target_id)}</a>`;
  const item = l.item_id ? `<a href="/items/${e(l.item_id)}">${e(l.item_name ?? "(item gone)")}</a>` : "";
  const noun = NOUN[l.target_type] ?? l.target_type ?? "";
  const by = l.member_name && l.target_type !== "member" ? ` by ${e(l.member_name)}` : "";
  if (l.target_type === "item") return `${item}${by}`;
  return `${e(noun)}${by}${item ? ` on ${item}` : ""}`;
}

function logDetails(l) {
  if (!l.details) return "";
  const d = JSON.parse(l.details);
  const parts = [];
  if (d.from && d.to) parts.push(`${e(d.from)} → ${e(d.to)}`);
  if (d.reasons) parts.push(`${d.flags} ${d.flags === 1 ? "report" : "reports"}: ${d.reasons.map((r) => e(REASONS[r] ?? r)).join(", ")}`);
  return parts.join(" · ");
}

export function auditLogPage({ entries, more }) {
  const rows = entries
    .map(
      (l) => `<tr><td class="nowrap">${e(l.created_at.slice(0, 16).replace("T", " "))}</td>
  <td>${e(l.actor_name)}<br><span class="muted small">${l.actor_role === "admin" ? "Administrator" : l.actor_role === "moderator" ? "Moderator" : "Member"}</span></td>
  <td>${e(ACTIONS[l.action] ?? l.action)}<br><span class="small">${logTarget(l)}</span></td>
  <td>${l.note ? e(l.note) : ""}${l.note && l.details ? "<br>" : ""}<span class="muted small">${logDetails(l)}</span></td></tr>`,
    )
    .join("");
  const last = entries[entries.length - 1];
  return `<h1>Admin</h1>${adminNav("/admin/log")}
<p class="muted">Every action by moderators and administrators: reports closed, images reviewed and roles changed. Times are UTC.</p>
${rows ? `<div class="table-wrap"><table><thead><tr><th>When</th><th>Who</th><th>What</th><th>Note</th></tr></thead><tbody>${rows}</tbody></table></div>` : "<p>Nothing yet.</p>"}
${more ? `<p><a href="/admin/log?before=${e(encodeURIComponent(last.created_at))}">Older</a></p>` : ""}`;
}
