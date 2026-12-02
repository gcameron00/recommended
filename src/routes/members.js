// Public member pages: name, photo, bio and recommendations. Never the
// email address or role.

import { page, notFound } from "../app.js";
import * as recs from "../recommendations.js";
import * as images from "../images.js";
import { isActive } from "../auth.js";
import { memberPage } from "../views-catalog.js";

export const memberRoutes = [["GET", "/members/:id", showMember]];

async function showMember(ctx) {
  const member = await ctx.env.DB.prepare("SELECT * FROM members WHERE id = ?").bind(ctx.params.id).first();
  if (!member || !isActive(member)) return notFound(ctx, "member");
  const photo = await images.loadImage(ctx.env, member.photo_id);
  const recommendations = await recs.byMember(ctx.env, member.id);
  return page(ctx, member.display_name, memberPage({ member, photo, recommendations, viewer: ctx.member }));
}
