import test from "node:test";
import assert from "node:assert/strict";
import { getConfiguredRoleIds, hasStaffRole, isOwner, isModerator, canManageTarget } from "../src/security/permissions.js";
import { mergeCommandDefinitions } from "../src/commands/merge.js";
import { isAutoLockProtectionEnabled } from "../src/config/guildConfig.js";

function member({ id, ownerId = "owner", roles = [], position = 1 } = {}) {
  return {
    id,
    guild: { ownerId },
    roles: {
      cache: { some: callback => roles.some(role => callback({ id: role })) },
      highest: { position, comparePositionTo(other) { return Math.sign(position - other.position); } },
    },
  };
}

test("configured role IDs are trimmed and empty values removed", () => {
  assert.deepEqual([...getConfiguredRoleIds(" 123, ,456 ")], ["123", "456"]);
});
test("only configured staff roles grant staff access", () => {
  const actor = member({ id: "staff", roles: ["mod-role"] });
  assert.equal(hasStaffRole(actor, { MODERATOR_ROLE_IDS: "mod-role" }), true);
  assert.equal(hasStaffRole(actor, { MODERATOR_ROLE_IDS: "other-role" }), false);
});
test("actual server owner and configured owner role are owners", () => {
  assert.equal(isOwner(member({ id: "owner" }), {}), true);
  assert.equal(isOwner(member({ id: "staff", roles: ["owner-role"] }), { OWNER_ROLE_IDS: "owner-role" }), true);
  assert.equal(isOwner(member({ id: "staff", roles: ["mod-role"] }), { OWNER_ROLE_IDS: "owner-role" }), false);
});
test("moderator role and owner access are recognized", () => {
  assert.equal(isModerator(member({ id: "staff", roles: ["mod-role"] }), { MODERATOR_ROLE_IDS: "mod-role" }), true);
  assert.equal(isModerator(member({ id: "owner" }), {}), true);
});
test("target management rejects self, bot, server owner and equal/higher roles", () => {
  const actor = member({ id: "actor", position: 5 });
  const bot = member({ id: "bot", position: 10 });
  assert.equal(canManageTarget(actor, member({ id: "actor", position: 1 }), bot), false);
  assert.equal(canManageTarget(actor, member({ id: "bot", position: 1 }), bot), false);
  assert.equal(canManageTarget(actor, member({ id: "owner", position: 1 }), bot), false);
  assert.equal(canManageTarget(actor, member({ id: "peer", position: 5 }), bot), false);
  assert.equal(canManageTarget(actor, member({ id: "higher", position: 6 }), bot), false);
});
test("target management allows a higher-ranked actor when the bot outranks the target", () => {
  const actor = member({ id: "actor", position: 8 });
  const target = member({ id: "target", position: 4 });
  const bot = member({ id: "bot", position: 6 });
  assert.equal(canManageTarget(actor, target, bot), true);
});
test("automatic server-wide lockdown protections require explicit v2 opt-in", () => {
  assert.equal(isAutoLockProtectionEnabled({ securityDefaultsVersion: 2, raidEnabled: true }, "raidEnabled"), true);
  assert.equal(isAutoLockProtectionEnabled({ securityDefaultsVersion: 2, raidEnabled: false }, "raidEnabled"), false);
  assert.equal(isAutoLockProtectionEnabled({ securityDefaultsVersion: 1, raidEnabled: true }, "raidEnabled"), false);
  assert.equal(isAutoLockProtectionEnabled({ raidEnabled: true }, "raidEnabled"), false);
  assert.equal(isAutoLockProtectionEnabled({ securityDefaultsVersion: 2, nukeEnabled: true }, "nukeEnabled"), true);
});
test("command manifests merge without deleting the other runtime's commands", () => {
  const existing = [{ id: "1", name: "ai", description: "worker definition", guild_id: "g1" }, { id: "2", name: "bank", description: "worker-only" }];
  const additions = [{ name: "ai", description: "node definition" }, { name: "warn", description: "node-only" }];
  const merged = mergeCommandDefinitions(existing, additions, { removeNames: ["old-alias"] });
  assert.deepEqual(merged.map(command => command.name), ["ai", "bank", "warn"]);
  assert.equal(merged[0].description, "worker definition");
  assert.equal("id" in merged[0], false);
});
test("command manifests can prefer the worker's updated definition", () => {
  const merged = mergeCommandDefinitions([{ name: "ai", description: "old" }], [{ name: "ai", description: "new" }], { preferAdditions: true });
  assert.equal(merged[0].description, "new");
});
