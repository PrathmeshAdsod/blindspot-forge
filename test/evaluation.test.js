import test from "node:test";
import assert from "node:assert/strict";
import {
  evaluate,
  compare,
  makeRoom,
  addCriterion,
  addBound,
  revise,
  start,
  assess,
  reveal,
  approve,
  coverage,
  projectRound,
} from "../src/domain.js";
const current = { bound: "Current", plan: "Current", other: "Current" };
const part = (value, unit, evidence = "plan", label = "") => ({
  value,
  unit,
  evidence,
  label,
});
const criterion = (type, unit, value, operator = "<=", strength = "Hard") => ({
  id: "c1",
  type,
  operator,
  strength,
  name: "Measure",
  scope: "Service",
  period: "Current term",
  bounds: [part(value, unit, "bound")],
});
const claim = (value, unit) => ({
  criterion: "c1",
  mode: "value",
  parts: [part(value, unit)],
});
const examples = [
  [
    "budget below limit",
    criterion("number", "USD", 75),
    claim(73, "USD"),
    "Satisfied",
  ],
  [
    "budget exactly at limit",
    criterion("number", "USD", 75),
    claim(75, "USD"),
    "Satisfied",
  ],
  [
    "budget breach",
    criterion("number", "USD", 75),
    claim(82, "USD"),
    "Violated",
  ],
  [
    "unconverted currency",
    criterion("number", "USD", 75),
    claim(50, "EUR"),
    "Unknown",
  ],
  [
    "capacity shortfall",
    criterion("number", "agents", 8, ">="),
    claim(5, "agents"),
    "Violated",
  ],
  [
    "unrelated units",
    criterion("number", "hours", 4),
    claim(3, "kg"),
    "Unknown",
  ],
  [
    "hours and minutes",
    criterion("number", "hours", 4),
    claim(240, "minutes"),
    "Satisfied",
  ],
  [
    "late date",
    criterion("date", "date", "2028-02-29"),
    claim("2028-03-01", "date"),
    "Violated",
  ],
  [
    "invalid leap day",
    criterion("date", "date", "2027-02-29"),
    claim("2027-03-01", "date"),
    "Unknown",
  ],
  [
    "strict ISO date",
    criterion("date", "date", "2027-01-31"),
    claim("01/30/2027", "date"),
    "Unknown",
  ],
  [
    "boolean required",
    criterion("boolean", "boolean", true, "="),
    claim(false, "boolean"),
    "Violated",
  ],
  [
    "ambiguous boolean",
    criterion("boolean", "boolean", true, "="),
    claim("no", "boolean"),
    "Unknown",
  ],
  [
    "capability match",
    criterion("category", "category", "lossless", "="),
    claim("lossless", "category"),
    "Satisfied",
  ],
  [
    "preference missed",
    criterion("number", "days", 4, "<=", "Preference"),
    claim(5, "days"),
    "Preference missed",
  ],
  [
    "unsupported value",
    criterion("number", "USD", 75),
    claim("about 70", "USD"),
    "Unknown",
  ],
  ["missing plan", criterion("number", "USD", 75), undefined, "Unknown"],
  [
    "contradictory estimates",
    criterion("number", "USD", 75),
    { mode: "value", parts: [part(70, "USD"), part(72, "USD", "other")] },
    "Contradiction",
  ],
  [
    "equivalent estimates",
    criterion("number", "hours", 4),
    { mode: "value", parts: [part(2, "hours"), part(120, "minutes", "other")] },
    "Satisfied",
  ],
  [
    "sum of components",
    criterion("number", "USD", 75000),
    { mode: "sum", parts: [part(25000, "USD"), part(48000, "USD", "other")] },
    "Satisfied",
  ],
  [
    "explicit applicability",
    criterion("number", "staff", 4),
    { mode: "na", parts: [part(0, "staff")], reason: "No night shift." },
    "Not applicable",
  ],
];
for (const [name, c, a, want] of examples)
  test(name, () => assert.equal(evaluate(c, a, current).state, want));
test("different scope and period use distinct criterion identities", () => {
  const a = {
    id: "a1",
    versions: [{ number: 1, name: "Plan", claims: [claim(3, "hours")] }],
  };
  const c = criterion("number", "hours", 4);
  assert.deepEqual(
    compare(
      {
        alternatives: [a],
        criteria: [c, { ...c, id: "c2", period: "Next term" }],
      },
      current,
    )[0].cells.map((x) => x.state),
    ["Satisfied", "Unknown"],
  );
});
test("conflicting limits only when both sources current", () => {
  const c = criterion("number", "USD", 75);
  c.bounds.push(part(76, "USD", "other"));
  assert.equal(evaluate(c, claim(70, "USD"), current).state, "Contradiction");
  assert.equal(
    evaluate(c, claim(70, "USD"), { ...current, other: "Changed" }).state,
    "Unknown",
  );
});
test("independent roles, sealed drafts, reveal, attribution, revision and final authority", () => {
  const r = makeRoom(
    {
      question: "Which service?",
      alternatives: ["A", "B"],
      driverName: "Driver",
      participants: [
        { id: "partner", name: "Partner", role: "Approver" },
        { id: "reader", name: "Reader", role: "Informed" },
      ],
      approver: "partner",
    },
    "owner",
    "now",
  );
  r.evidence = [{ id: "bound" }, { id: "plan" }];
  addCriterion(r, "owner", criterion("number", "hours", 4));
  revise(
    r,
    "partner",
    { id: "a1", name: "A", change: "Verified", claims: [claim(3, "hours")] },
    "now",
  );
  start(r, "owner", "now");
  const response = {
    round: 1,
    preference: "a1",
    considered: ["plan"],
    reason: "private",
    submitted: false,
  };
  assert.throws(() => assess(r, "reader", response, "now"));
  assess(r, "partner", response, "now");
  assert.equal(
    projectRound(r.rounds[0], "owner", new Set(["plan"])).reviews.length,
    0,
  );
  assert.equal(projectRound(r.rounds[0], "owner", new Set()).own, null);
  assert.throws(() => reveal(r, "owner", true, "now"));
  assess(r, "partner", { ...response, submitted: true }, "now");
  assert.throws(() => reveal(r, "partner", true, "now"));
  assert.throws(() => reveal(r, "owner", false, "now"));
  reveal(r, "owner", true, "now");
  assert.deepEqual(r.rounds[0].missing, ["owner"]);
  assert.deepEqual(coverage(r.evidence, r.rounds[0].reviews), [
    { id: "bound", actors: [] },
    { id: "plan", actors: ["partner"] },
  ]);
  assert.ok(
    projectRound(r.rounds[0], "owner", new Set()).reviews[0].restricted,
  );
  revise(
    r,
    "owner",
    {
      id: "a1",
      name: "A revised",
      change: "New plan",
      claims: [claim(2, "hours")],
    },
    "next",
  );
  const decision = { alternative: "a1", rationale: "Confirmed capacity" };
  assert.throws(() => approve(r, "partner", decision, current, "next"));
  start(r, "owner", "next");
  assess(r, "owner", { ...response, round: 2, submitted: true }, "next");
  reveal(r, "owner", true, "next");
  assert.throws(() => approve(r, "owner", decision, current, "next"));
  approve(r, "partner", decision, current, "next");
  assert.equal(r.record.version, 3);
  assert.equal(r.record.feasibility, "Feasible");
});
test("independent numerical oracle across units and thresholds", () => {
  let count = 0;
  for (const hours of [1, 2, 4, 6, 8, 12, 24, 48])
    for (const delta of [-60, -1, 0, 1, 60])
      for (const op of ["<=", ">=", "="]) {
        const observed = hours * 60 + delta;
        const goal =
          op === "<=" ? delta <= 0 : op === ">=" ? delta >= 0 : delta === 0;
        assert.equal(
          evaluate(
            criterion("number", "hours", hours, op),
            claim(observed, "minutes"),
            current,
          ).state,
          goal ? "Satisfied" : "Violated",
        );
        count++;
      }
  assert.equal(count, 120);
});
