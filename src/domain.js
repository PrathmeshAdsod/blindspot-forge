import Decimal from "decimal.js";
import { z } from "zod";
export const text = z.string().trim().min(1).max(180);
export const note = z.string().trim().max(1000).default("");
export const key = z.string().regex(/^[a-zA-Z0-9:_-]{1,100}$/);
export const refSchema = z.object({
  kind: z.enum(["jira", "wiki"]),
  id: z.string().regex(/^(?:[1-9]\d{0,18}|[A-Z][A-Z0-9_]*-[1-9]\d*)$/),
});
export function requireThat(test, message) {
  if (!test) throw Error(message);
}
export const latest = (a) => a.versions.at(-1);
export const roundOf = (r) => r.rounds.at(-1);
export const getById = (list, id) => {
  const item = list.find((x) => x.id === id);
  requireThat(item, "That item is unavailable.");
  return item;
};
export function makeRoom(input, account, at) {
  const d = z
    .object({
      question: text,
      objective: note,
      deadline: z.union([z.literal(""), z.iso.date()]).default(""),
      alternatives: z.array(text).min(2).max(8),
      driverName: text,
      approver: key.optional(),
      participants: z
        .array(
          z.object({
            id: key,
            name: text,
            role: z.enum(["Contributor", "Informed", "Approver"]),
          }),
        )
        .max(11)
        .default([]),
    })
    .parse(input);
  const people = [
    { id: account, name: d.driverName, role: "Driver" },
    ...d.participants,
  ];
  const approver = d.approver || account;
  requireThat(
    new Set(people.map((p) => p.id)).size === people.length &&
      people.some((p) => p.id === approver && p.role !== "Informed"),
    "Choose distinct participants and an active approver.",
  );
  return {
    schema: 1,
    question: d.question,
    objective: d.objective,
    deadline: d.deadline,
    driver: account,
    approver,
    people,
    created: at,
    phase: "Prepare",
    alternatives: d.alternatives.map((name, i) => ({
      id: "a" + (i + 1),
      versions: [
        {
          number: 1,
          name,
          change: "Initial alternative",
          assumptions: "",
          tradeoffs: "",
          claims: [],
          by: account,
          at,
        },
      ],
    })),
    evidence: [],
    criteria: [],
    rounds: [],
    concerns: [],
    operations: [],
    record: null,
  };
}
export function member(r, id) {
  const p = r.people.find((p) => p.id === id);
  requireThat(p, "This decision room is private to its participants.");
  return p;
}
export function writer(r, id) {
  requireThat(
    member(r, id).role !== "Informed",
    "This participant has read-only access.",
  );
}
export function driver(r, id) {
  requireThat(r.driver === id, "Only the decision driver can do that.");
}
export function editable(r) {
  requireThat(
    ["Prepare", "Revealed"].includes(r.phase),
    "Prepare a new version after the round has been revealed.",
  );
}
export function changed(r) {
  r.phase = "Prepare";
}
const scalar = z.union([
  z.number().finite().min(-1e12).max(1e12),
  z.string().trim().min(1).max(120),
  z.boolean(),
]);
export const measurement = z.object({
  value: scalar,
  unit: z.string().trim().max(45),
  evidence: key,
  label: z.string().trim().max(100).default(""),
});
const factors = {
  hours: ["minutes", 60],
  minutes: ["minutes", 1],
  days: ["minutes", 1440],
  kg: ["g", 1000],
  g: ["g", 1],
};
export function normalize(raw, unit, type) {
  if (type === "date")
    return unit === "date" && z.iso.date().safeParse(raw).success
      ? { value: raw, unit }
      : null;
  if (type === "boolean")
    return unit === "boolean" && [true, false].includes(raw)
      ? { value: raw, unit }
      : null;
  if (type === "category")
    return unit === "category" && typeof raw === "string" && raw.trim()
      ? { value: raw.trim(), unit }
      : null;
  if (typeof raw !== "number" || !Number.isFinite(raw) || !unit) return null;
  const [family, factor] = Object.hasOwn(factors, unit)
    ? factors[unit]
    : [unit, 1];
  const d = new Decimal(raw);
  if (d.decimalPlaces() > 6 || d.abs().gt(1e12)) return null;
  return { value: d.times(factor).toString(), unit: family };
}
export function addCriterion(r, actor, data) {
  driver(r, actor);
  editable(r);
  const d = z
    .object({
      name: text,
      scope: text,
      period: text,
      type: z.enum(["number", "date", "category", "boolean"]),
      operator: z.enum(["<=", ">=", "="]),
      strength: z.enum(["Hard", "Preference"]),
      bounds: z.array(measurement).min(1).max(4),
    })
    .parse(data);
  requireThat(
    d.type === "number" || d.type === "date" || d.operator === "=",
    "Use equality for categories and boolean requirements.",
  );
  requireThat(
    !r.criteria.some(
      (c) =>
        [c.name, c.scope, c.period].join("|") ===
        [d.name, d.scope, d.period].join("|"),
    ),
    "This metric already exists in that scope and period. Add a competing source to it.",
  );
  requireThat(r.criteria.length < 12, "This room supports twelve criteria.");
  d.bounds.forEach((b) => getById(r.evidence, b.evidence));
  r.criteria.push({ ...d, id: "c" + (r.criteria.length + 1) });
  changed(r);
}
export function addBound(r, actor, data) {
  driver(r, actor);
  editable(r);
  const c = getById(r.criteria, data.criterion),
    b = measurement.parse(data.bound);
  getById(r.evidence, b.evidence);
  if (data.replace === true) {
    c.history = [...(c.history || []), { bounds: c.bounds, by: actor }];
    c.bounds = [];
  }
  requireThat(
    c.bounds.length < 4,
    "The limit is four source claims per criterion.",
  );
  c.bounds.push(b);
  changed(r);
}
export const claimSchema = z.object({
  criterion: key,
  mode: z.enum(["value", "sum", "na"]),
  parts: z.array(measurement).max(8),
  reason: note,
});
export function revise(r, actor, data, at) {
  writer(r, actor);
  editable(r);
  const d = z
    .object({
      id: key.optional(),
      name: text,
      change: text,
      assumptions: note,
      tradeoffs: note,
      claims: z.array(claimSchema).max(12),
    })
    .parse(data);
  requireThat(
    new Set(d.claims.map((c) => c.criterion)).size === d.claims.length,
    "Use one evaluation per criterion.",
  );
  d.claims.forEach((c) => {
    getById(r.criteria, c.criterion);
    c.parts.forEach((m) => getById(r.evidence, m.evidence));
    requireThat(
      c.mode === "na" ? !!c.reason && c.parts.length === 1 : c.parts.length > 0,
      "Supply evidence for each value or applicability decision.",
    );
    requireThat(
      c.mode !== "sum" ||
        (new Set(c.parts.map((p) => p.label)).size === c.parts.length &&
          c.parts.every((p) => p.label)),
      "Name each component distinctly.",
    );
  });
  const a = d.id
    ? getById(r.alternatives, d.id)
    : { id: "a" + (r.alternatives.length + 1), versions: [] };
  requireThat(
    a.versions.length < 12 && (d.id || r.alternatives.length < 8),
    "Alternative capacity reached.",
  );
  if (!d.id) r.alternatives.push(a);
  a.versions.push({
    number: a.versions.length + 1,
    name: d.name,
    change: d.change,
    assumptions: d.assumptions,
    tradeoffs: d.tradeoffs,
    claims: d.claims,
    by: actor,
    at,
  });
  changed(r);
}
export function evaluate(c, claim, status) {
  const result = (state, detail, values = {}) => ({ state, detail, ...values });
  const normalized = (m) => normalize(m.value, m.unit, c.type);
  if (!claim || !c.bounds.length)
    return result("Unknown", "Confirmed evidence is missing.");
  const all = [...c.bounds, ...claim.parts];
  if (all.some((m) => status[m.evidence] !== "Current"))
    return result(
      "Unknown",
      "A source is unavailable, changed or unconfirmed.",
    );
  if (claim.mode === "na") return result("Not applicable", claim.reason);
  const bounds = c.bounds.map(normalized),
    actual = claim.parts.map(normalized);
  if (
    !actual.length ||
    [...bounds, ...actual].some((m) => !m) ||
    new Set([...bounds, ...actual].map((m) => m.unit)).size !== 1
  )
    return result("Unknown", "Values or units are incompatible.");
  if (
    new Set(bounds.map((m) => m.value)).size > 1 ||
    (claim.mode === "value" && new Set(actual.map((m) => m.value)).size > 1)
  )
    return result(
      "Contradiction",
      "Confirmed sources give incompatible claims for the same measure.",
    );
  if (claim.mode === "sum" && c.type !== "number")
    return result("Unknown", "Only numeric components can be added.");
  const v =
      claim.mode === "sum"
        ? actual.reduce((a, m) => a.plus(m.value), new Decimal(0)).toString()
        : actual[0].value,
    limit = bounds[0].value;
  const order =
    c.type === "number"
      ? new Decimal(v).cmp(limit)
      : v === limit
        ? 0
        : v < limit
          ? -1
          : 1;
  const pass =
    c.operator === "<="
      ? order <= 0
      : c.operator === ">="
        ? order >= 0
        : order === 0;
  return result(
    pass
      ? "Satisfied"
      : c.strength === "Hard"
        ? "Violated"
        : "Preference missed",
    String(v) +
      " " +
      c.operator +
      " " +
      String(limit) +
      " (" +
      bounds[0].unit +
      ")",
    {
      unit: bounds[0].unit,
      actual:
        c.type === "number" && new Decimal(Number(v)).eq(v) ? Number(v) : v,
      limit:
        c.type === "number" && new Decimal(Number(limit)).eq(limit)
          ? Number(limit)
          : limit,
    },
  );
}
export function compare(r, status) {
  return r.alternatives.map((a) => {
    const v = latest(a),
      cells = r.criteria.map((c) => ({
        criterion: c.id,
        ...evaluate(
          c,
          v.claims.find((m) => m.criterion === c.id),
          status,
        ),
      }));
    const hard = cells.filter(
      (x) => getById(r.criteria, x.criterion).strength === "Hard",
    );
    return {
      id: a.id,
      name: v.name,
      version: v.number,
      cells,
      feasibility: hard.some((x) => x.state === "Violated")
        ? "Blocked"
        : hard.length &&
            hard.some((x) => x.state === "Satisfied") &&
            hard.every((x) => ["Satisfied", "Not applicable"].includes(x.state))
          ? "Feasible"
          : "Unresolved",
    };
  });
}
export function start(r, id, at) {
  driver(r, id);
  requireThat(
    r.phase === "Prepare" && r.rounds.length < 10,
    "Prepare alternatives before starting a new round.",
  );
  r.rounds.push({
    number: r.rounds.length + 1,
    at,
    versions: r.alternatives.map((a) => ({
      id: a.id,
      number: latest(a).number,
    })),
    evidenceIds: r.evidence.map((e) => e.id),
    expected: r.people.filter((p) => p.role !== "Informed").map((p) => p.id),
    reviews: [],
    revealed: null,
  });
  r.phase = "Independent review";
}
export function assess(r, id, data, at) {
  writer(r, id);
  requireThat(r.phase === "Independent review", "This round is closed.");
  const round = roundOf(r);
  const d = z
    .object({
      round: z.number().int(),
      preference: z.union([key, z.literal("")]),
      considered: z.array(key).max(32),
      concerns: note,
      assumptions: note,
      missing: note,
      changes: note,
      reason: note,
      factsAccepted: z.boolean().default(false),
      submitted: z.boolean(),
    })
    .parse(data);
  requireThat(
    d.round === round.number &&
      (!d.preference || round.versions.some((a) => a.id === d.preference)),
    "Reload the current alternatives.",
  );
  d.considered = [...new Set(d.considered)];
  d.considered.forEach((k) => getById(r.evidence, k));
  const previous = round.reviews.find((x) => x.actor === id);
  requireThat(!previous?.submitted, "This review has already been submitted.");
  const v = { ...d, actor: id, at };
  if (previous) Object.assign(previous, v);
  else round.reviews.push(v);
}
export function reveal(r, id, allowIncomplete, at) {
  driver(r, id);
  requireThat(
    r.phase === "Independent review",
    "Start an independent round first.",
  );
  const s = roundOf(r),
    submitted = s.reviews.filter((x) => x.submitted);
  requireThat(
    submitted.length,
    "At least one independent submission is required.",
  );
  const missing = s.expected.filter(
    (p) => !submitted.some((q) => q.actor === p),
  );
  requireThat(
    !missing.length || allowIncomplete === true,
    "Confirm that the missing contributions will be recorded.",
  );
  s.missing = missing;
  s.revealed = at;
  r.phase = "Revealed";
}
export function coverage(evidence, reviews) {
  return evidence.map((e) => ({
    id: e.id,
    actors: reviews
      .filter((v) => v.submitted && v.considered.includes(e.id))
      .map((v) => v.actor),
  }));
}
export function projectRound(round, actor, visible) {
  if (!round) return null;
  const allowed = (v) => v.considered.every((id) => visible.has(id));
  const render = (v) =>
    allowed(v)
      ? v
      : {
          actor: v.actor,
          submitted: v.submitted,
          restricted: true,
          considered: [],
        };
  return {
    number: round.number,
    at: round.at,
    blockedAtReveal: round.blockedAtReveal ?? null,
    revealed: round.revealed,
    versions: round.versions,
    evidenceIds: round.evidenceIds,
    expected: round.expected,
    submitted: round.reviews.filter((v) => v.submitted).length,
    missing: round.revealed ? round.missing : [],
    own: round.reviews.find((v) => v.actor === actor)
      ? render(round.reviews.find((v) => v.actor === actor))
      : null,
    reviews: round.revealed
      ? round.reviews.filter((v) => v.submitted).map(render)
      : [],
  };
}
export function approve(r, id, data, status, at) {
  requireThat(id === r.approver, "Only the designated approver can decide.");
  requireThat(
    r.phase === "Revealed",
    "Reveal a review of the current alternatives first.",
  );
  const d = z
    .object({
      alternative: key,
      rationale: text,
      conditions: note,
      exception: note,
    })
    .parse(data);
  const a = getById(compare(r, status), d.alternative);
  requireThat(
    a.feasibility === "Feasible" || d.exception.trim(),
    "Record an explicit exception for an unresolved or blocked choice.",
  );
  r.record = {
    ...d,
    version: a.version,
    feasibility: a.feasibility,
    by: id,
    at,
    round: roundOf(r).number,
  };
  r.phase = "Approved";
}
