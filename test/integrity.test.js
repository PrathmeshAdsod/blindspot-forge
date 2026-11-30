import test from "node:test";
import assert from "node:assert/strict";
import { reviewFindings } from "../src/findings.js";
import { evaluate } from "../src/domain.js";
test("different priorities require explicit acceptance of the same cited facts", () => {
  const a = {
      submitted: true,
      factsAccepted: true,
      preference: "a",
      actor: "first",
      considered: ["one", "two"],
    },
    b = { ...a, actor: "second", preference: "b", considered: ["two", "one"] };
  assert.equal(reviewFindings([a, b]).tradeoffs.length, 1);
  for (const change of [
    { factsAccepted: false },
    { restricted: true },
    { considered: ["one"] },
    { submitted: false },
    { preference: "a" },
  ])
    assert.equal(reviewFindings([a, { ...b, ...change }]).tradeoffs.length, 0);
});
test("unavailable supporting material does not authorize an applicability exception", () => {
  const c = {
    type: "number",
    strength: "Hard",
    operator: "<=",
    bounds: [{ value: 5, unit: "agents", evidence: "e1" }],
  };
  const claim = {
    mode: "na",
    reason: "Customer inactive",
    parts: [{ evidence: "e2", value: "inactive", unit: "category" }],
  };
  assert.equal(
    evaluate(c, claim, { e1: "Current", e2: "Unavailable" }).state,
    "Unknown",
  );
});
test("decimal expense components preserve an inclusive threshold", () => {
  const c = {
    type: "number",
    operator: "<=",
    strength: "Hard",
    bounds: [{ value: 0.3, unit: "USD", evidence: "e" }],
  };
  assert.equal(
    evaluate(
      c,
      {
        mode: "sum",
        parts: [0.1, 0.2].map((value) => ({
          value,
          unit: "USD",
          evidence: "e",
        })),
      },
      { e: "Current" },
    ).state,
    "Satisfied",
  );
});
