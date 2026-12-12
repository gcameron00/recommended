// The feedback form. What members write goes to the site's developers.

import { escape as e } from "./lib/http.js";
import { FEEDBACK_TYPES, MAX_TEXT } from "./feedback.js";
import { SECURITY_EMAIL } from "./views-privacy.js";
import { SITE_NAME } from "./email.js";

const notice = (text, kind = "info") => (text ? `<p class="notice ${kind}">${e(text)}</p>` : "");

export function feedbackPage({ from = null, type = "", text = "", error = null, sent = false, unavailable = false }) {
  const back = from ? `<p><a href="${e(from)}">Back to where you were</a></p>` : "";
  if (sent) {
    return `<h1>Thank you</h1>
<p>Your feedback has been sent to the people who build ${SITE_NAME}. We read everything, though we can't reply to each message.</p>
${back}
<p class="muted small"><a href="/feedback${from ? `?from=${e(encodeURIComponent(from))}` : ""}">Send more feedback</a></p>`;
  }
  const options = FEEDBACK_TYPES.map(
    ([id, label]) => `<label class="check"><input type="radio" name="type" value="${id}"${type === id ? " checked" : ""} required> ${e(label)}</label>`,
  ).join("");
  return `<h1>Send feedback</h1>
<p>Something not working, an idea, or something unclear about the site? Tell the people who build it.</p>
<ul class="small">
  <li>About a recommendation, item or comment that's wrong or offensive? Use its <strong>Report</strong> link instead, so the moderators see it.</li>
  <li>A security problem? Email <a href="mailto:${SECURITY_EMAIL}">${SECURITY_EMAIL}</a>.</li>
</ul>
${unavailable ? notice("Feedback can't be sent right now. Please try again later.", "error") : ""}
${notice(error, "error")}
<form method="post" action="/feedback" class="stack" data-feedback-form>
  <fieldset class="plain"><legend>What is it?</legend>${options}</fieldset>
  <label><span class="label-text">Your feedback</span>
    <textarea name="text" rows="7" maxlength="${MAX_TEXT}" required>${e(text)}</textarea></label>
  <input type="hidden" name="from" value="${e(from ?? "")}">
  <input type="hidden" name="viewport" value="" data-viewport>
  <p class="muted small">We read everything but don't reply individually. Feedback may be summarised in a public GitHub issue, never with your name. With it we send the page you came from and your browser and screen size, to help find problems. <a href="/privacy#feedback">More about feedback</a></p>
  <button${unavailable ? " disabled" : ""}>Send feedback</button>
</form>
${back}`;
}
