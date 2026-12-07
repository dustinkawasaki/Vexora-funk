import test from "node:test";
import assert from "node:assert/strict";
import { classifyInsult } from "../src/moderation/insultFilter.js";

test("detects common German insults", () => {
  assert.equal(classifyInsult("Du bist ein Vollidiot!", { level: "green" }).unsafe, true);
  assert.equal(classifyInsult("Du Arschloch", { level: "green" }).unsafe, true);
});

test("normalizes case, punctuation, and common obfuscation", () => {
  assert.equal(classifyInsult("DU 1D10T", { level: "green" }).unsafe, true);
  assert.equal(classifyInsult("a.r.s.c.h.l.o.c.h", { level: "green" }).unsafe, true);
});

test("respects filter levels", () => {
  assert.equal(classifyInsult("Du bist ein Noob", { level: "green" }).unsafe, false);
  assert.equal(classifyInsult("Du bist ein Noob", { level: "red" }).unsafe, true);
});

test("supports server-specific custom terms", () => {
  assert.equal(classifyInsult("du bist ein bananenkoenig", { customTerms: "bananenkoenig" }).unsafe, true);
});

test("does not flag ordinary conversation by default", () => {
  assert.equal(classifyInsult("Guten Morgen, wie geht es dir?", { level: "medium" }).unsafe, false);
});
