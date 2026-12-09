// Sending email through the Cloudflare Email Service binding (env.EMAIL).
//
// In Previews the binding is restricted by Cloudflare to reviewer addresses
// (allowed_destination_addresses in wrangler.toml). When a Preview tries to
// send to anyone else, Cloudflare refuses, and we show the code on screen
// instead. Production never shows codes on screen.

import { CODE_MINUTES } from "./auth.js";

// The brand shown on pages and in emails. Matches the temporary domain
// goodshout.club for now (docs/plan.md, "Brand name").
export const SITE_NAME = "Good Shout";

const NOT_ALLOWED = "E_RECIPIENT_NOT_ALLOWED";

// Returns { sent: true } or, outside production only, { sent: false } so the
// caller shows the code on screen. Throws if production cannot send.
export async function sendCode(env, { to, code, purpose }) {
  const production = env.ENVIRONMENT === "production";
  const subject = {
    join: `Your ${SITE_NAME} sign-up code`,
    delete: `Your code to delete your ${SITE_NAME} account`,
  }[purpose] ?? `Your ${SITE_NAME} login code`;
  const warning = purpose === "delete" ? "Entering it deletes your account for good." : "";
  const text = [
    `Your code is ${code}`,
    "",
    `Enter it on the ${SITE_NAME} page you just came from. It expires in ${CODE_MINUTES} minutes.`,
    ...(warning ? ["", warning] : []),
    "",
    "If you didn't ask for this, you can ignore this email.",
  ].join("\n");

  if (!env.EMAIL) {
    if (production) throw new Error("No EMAIL binding in production");
    return { sent: false };
  }
  try {
    await env.EMAIL.send({
      from: { email: env.MAIL_FROM, name: SITE_NAME },
      to,
      subject,
      text,
      html: `<p>Your code is</p><p style="font-size:28px;font-weight:bold;letter-spacing:4px">${code}</p>
<p>Enter it on the ${SITE_NAME} page you just came from. It expires in ${CODE_MINUTES} minutes.</p>
${warning ? `<p><strong>${warning}</strong></p>` : ""}
<p>If you didn't ask for this, you can ignore this email.</p>`,
    });
    return { sent: true };
  } catch (err) {
    const notAllowed = err?.code === NOT_ALLOWED || String(err?.message).includes(NOT_ALLOWED);
    if (notAllowed && !production) return { sent: false };
    throw err;
  }
}
