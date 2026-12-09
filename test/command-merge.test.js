import test from "node:test";
import assert from "node:assert/strict";
import { mergeCommandDefinitions } from "../src/commands/merge.js";

test("preserves commands registered by the other VEXORA runtime", () => {
  const result = mergeCommandDefinitions(
    [{ id: "1", name: "warn", description: "Gateway command" }, { id: "2", name: "job", description: "existing job" }],
    [{ name: "job", description: "Worker job" }, { name: "kick", description: "Worker kick" }],
  );
  assert.deepEqual(result.map(command => command.name), ["warn", "job", "kick"]);
  assert.equal(result.find(command => command.name === "job").description, "existing job");
  assert.equal("id" in result[0], false);
});

test("can prefer new definitions and remove obsolete commands", () => {
  const result = mergeCommandDefinitions(
    [{ name: "job", description: "old" }, { name: "kündigen" }, { name: "setup" }],
    [{ name: "job", description: "new" }, { name: "setup", description: "new setup" }],
    { preferAdditions: true, removeNames: ["kündigen", "setup"] },
  );
  assert.deepEqual(result, [{ name: "job", description: "new" }]);
});
