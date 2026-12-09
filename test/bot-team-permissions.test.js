import test from "node:test";
import assert from "node:assert/strict";
import { hasBotTeamRole } from "../src/security/permissions.js";

test("teammitglied receives team-level access but not moderator access", () => {
  const member = { bot_role: "teammitglied", global_banned: false };
  assert.equal(hasBotTeamRole(member, "teammitglied"), true);
  assert.equal(hasBotTeamRole(member, "moderator"), false);
});

test("moderator receives moderator access but not admin access", () => {
  const moderator = { bot_role: "moderator", global_banned: false };
  assert.equal(hasBotTeamRole(moderator, "moderator"), true);
  assert.equal(hasBotTeamRole(moderator, "admin"), false);
});

test("admin inherits moderator-level permissions", () => {
  const admin = { bot_role: "admin", global_banned: false };
  assert.equal(hasBotTeamRole(admin, "moderator"), true);
  assert.equal(hasBotTeamRole(admin, "admin"), true);
});

test("global ban overrides an otherwise valid internal team role", () => {
  assert.equal(hasBotTeamRole({ bot_role: "admin", global_banned: true }, "moderator"), false);
});

test("unknown roles do not receive internal team permissions", () => {
  assert.equal(hasBotTeamRole({ bot_role: "owner", global_banned: false }, "teammitglied"), false);
});
