import React, { useState } from "react";
import { reviewFindings } from "../src/findings.js";
import { Field, Form, Btn, Input, Area, last } from "./forms.jsx";
export function Create({ call, created, options, example, busy }) {
  const [createRequest] = useState(() => crypto.randomUUID());
  const [members, M] = useState([]),
    [hits, H] = useState([]),
    [query, Q] = useState("");
  return (
    <Form
      disabled={busy}
      label={
        example
          ? "Create example room and source records"
          : "Create decision room"
      }
      submit={async (d) => {
        const result = await call("create", {
          ...d,
          request: createRequest,
          alternatives: (d.alternatives || "")
            .split("\n")
            .map((x) => x.trim())
            .filter(Boolean),
          participants: members,
          approver: members.find((p) => p.role === "Approver")?.id,
          ...(example ? { example } : {}),
        });
        if (result) created(result.number, !!example);
      }}
    >
      {example ? (
        <>
          <p className="sub">
            Creates a fictional decision room, a real Jira work item and
            published Confluence evidence pages in the selected space. All
            example stakeholder reviews are labeled.
          </p>
          <Options options={options} />
        </>
      ) : (
        <>
          <Input
            label="Decision question"
            name="question"
            required
            placeholder="What decision does the team need to make?"
          />
          <Area label="Objective and significance" name="objective" />
          <Area
            label="Initial alternatives, one per line"
            name="alternatives"
            required
            placeholder={"First alternative\nSecond alternative"}
          />
          <Input label="Review deadline" name="deadline" type="date" />
          <fieldset>
            <legend>Decision roles</legend>
            <p>
              You are the driver and default approver. Add contributors for
              independent reviews.
            </p>
            <div className="inline">
              <input
                aria-label="Find participant"
                value={query}
                onChange={(e) => Q(e.target.value)}
                placeholder="Search Atlassian users"
              />
              <Btn
                onClick={async () => H((await call("people", { query })) || [])}
              >
                Find
              </Btn>
            </div>
            {hits
              .filter((p) => !members.some((m) => m.id === p.id))
              .map((p) => (
                <Btn
                  key={p.id}
                  onClick={() => M([...members, { ...p, role: "Contributor" }])}
                >
                  {p.name} +
                </Btn>
              ))}
            {members.map((p) => (
              <div className="inline" key={p.id}>
                <span>{p.name}</span>
                <select
                  aria-label={"Role for " + p.name}
                  value={p.role}
                  onChange={(e) =>
                    M(
                      members.map((m) =>
                        m.id === p.id
                          ? { ...m, role: e.target.value }
                          : m.role === "Approver" &&
                              e.target.value === "Approver"
                            ? { ...m, role: "Contributor" }
                            : m,
                      ),
                    )
                  }
                >
                  {["Contributor", "Informed", "Approver"].map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </select>
                <Btn onClick={() => M(members.filter((x) => x.id !== p.id))}>
                  Remove
                </Btn>
              </div>
            ))}
          </fieldset>
        </>
      )}
    </Form>
  );
}
export function Options({ options }) {
  return (
    <>
      <Field label="Confluence space">
        <select name="space" required defaultValue="">
          <option value="">Select a space</option>
          {options.spaces.map((x) => (
            <option key={x.id} value={x.id}>
              {x.name}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Jira work type">
        <select
          name="issueType"
          key={options.types.length ? "loaded" : "loading"}
          required
          defaultValue={
            options.types.find((t) => !t.subtask && t.name === "Task")?.id || ""
          }
        >
          <option value="">Select a work type</option>
          {options.types
            .filter((x) => !x.subtask)
            .map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
        </select>
      </Field>
    </>
  );
}
export function Discovery({ r, call, send, options, editable = true }) {
  const [result, R] = useState(null),
    [doc, D] = useState(null),
    [source, S] = useState(null),
    [idx, I] = useState(0);
  const query = async (action, data) => {
    const v = await call(action, { number: r.number, ...data });
    if (v) {
      R(v);
      D(null);
    }
  };
  const inspect = async (ref) => {
    const v = await call("inspect", { number: r.number, ref });
    if (v) {
      D(v);
      S(ref);
      I(0);
    }
  };
  return (
    <>
      <div className="tools">
        <Btn
          className="primary"
          onClick={() => query("discover", { mode: "graph" })}
        >
          Discover with Teamwork Graph
        </Btn>
        <Btn onClick={() => query("discover", { mode: "rest" })}>
          Browse Jira
        </Btn>
      </div>
      {options.spaces.length > 0 && (
        <Field label="Browse published Confluence pages">
          <select
            defaultValue=""
            onChange={(e) =>
              e.target.value && query("pages", { space: e.target.value })
            }
          >
            <option value="">Choose a space</option>
            {options.spaces.map((s) => (
              <option value={s.id} key={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </Field>
      )}
      <details>
        <summary>Open a known source</summary>
        <Form label="Inspect source" submit={(d) => inspect(d)}>
          <Field label="Source type">
            <select name="kind">
              <option value="jira">Jira work item</option>
              <option value="wiki">Confluence page</option>
            </select>
          </Field>
          <Input name="id" label="Work item key or page ID" required />
        </Form>
      </details>
      {result && (
        <section>
          <h3>{result.origin}</h3>
          <p>{result.why}</p>
          {result.items.map((s) => (
            <div className="sourceLine" key={s.kind + s.id}>
              <Btn onClick={() => inspect(s)}>{s.title}</Btn>
              {s.kind === "jira" && (
                <Btn
                  onClick={() =>
                    query("linked", { id: s.id, receipt: result.receipt })
                  }
                >
                  Links
                </Btn>
              )}
            </div>
          ))}
          {!result.items.length && (
            <p>No accessible results in this selection.</p>
          )}
          {result.cursor && (
            <Btn
              onClick={() =>
                query("discover", {
                  mode: result.origin === "Teamwork Graph" ? "graph" : "rest",
                  cursor: result.cursor,
                })
              }
            >
              Next results
            </Btn>
          )}
        </section>
      )}
      {doc && (
        <section>
          <h3>{doc.title}</h3>
          <p>
            {doc.kind === "jira" ? "Jira" : "Confluence"} · Revision{" "}
            {doc.version}
          </p>
          {doc.passages.length && !editable ? (
            <>
              <Field label="Source passage">
                <select value={idx} onChange={(e) => I(Number(e.target.value))}>
                  {doc.passages.map((s, i) => (
                    <option key={i} value={i}>
                      {s.slice(0, 95)}
                    </option>
                  ))}
                </select>
              </Field>
              <blockquote>{doc.passages[idx]}</blockquote>
            </>
          ) : doc.passages.length ? (
            <Form
              key={doc.id}
              label="Confirm selected evidence"
              submit={(d) =>
                send("evidence", {
                  ref: source,
                  version: doc.version,
                  index: idx,
                  label: d.label,
                  receipt: result?.receipt,
                })
              }
            >
              <Field label="Source passage">
                <select value={idx} onChange={(e) => I(Number(e.target.value))}>
                  {doc.passages.map((s, i) => (
                    <option key={i} value={i}>
                      {s.slice(0, 95)}
                    </option>
                  ))}
                </select>
              </Field>
              <blockquote>{doc.passages[idx]}</blockquote>
              <Input
                key={idx}
                label="Evidence label"
                name="label"
                defaultValue={doc.title.slice(0, 130)}
                required
              />
            </Form>
          ) : (
            <p>This source has no supported text passages.</p>
          )}
        </section>
      )}
    </>
  );
}
const amountFormat = new Intl.NumberFormat("en-US", {
  maximumFractionDigits: 6,
});
function displayMeasure(value, unit) {
  if (typeof value !== "number") return String(value);
  return amountFormat.format(value) + " " + unit;
}
function ReviewedChanges({ room, round, inspect }) {
  return round.changes.map((change) => {
    const version = room.alternatives
      .find((a) => a.id === change.id)
      .versions.find((v) => v.number === change.toVersion);
    return (
      <article className="reviewChange" key={change.id}>
        <h3>{change.name}</h3>
        <div className="changeOutcomes">
          <span>
            v{change.fromVersion} <Status value={change.fromOutcome} />
          </span>
          <span aria-hidden="true">→</span>
          <span>
            v{change.toVersion} <Status value={change.toOutcome} />
          </span>
        </div>
        <p>{version.change}</p>
        {change.measures.map((m) => {
          const criterion = room.criteria.find((c) => c.id === m.criterion);
          const claim = version.claims.find((c) => c.criterion === m.criterion);
          return (
            <div className="measureChange" key={m.criterion}>
              <strong>{criterion.name}</strong>
              <p>
                {displayMeasure(m.before, m.unit)} →{" "}
                <b>{displayMeasure(m.after, m.unit)}</b> ·{" "}
                {criterion.operator === "<="
                  ? "Maximum"
                  : criterion.operator === ">="
                    ? "Minimum"
                    : "Required"}{" "}
                {displayMeasure(m.limit, m.unit)}
              </p>
              {claim.parts.map((part, i) => {
                const source = room.evidence.find(
                  (e) => e.id === part.evidence,
                );
                return (
                  <Btn className="text" key={i} onClick={() => inspect(source)}>
                    {part.label
                      ? part.label +
                        " · " +
                        displayMeasure(part.value, part.unit)
                      : source.label}
                  </Btn>
                );
              })}
            </div>
          );
        })}
      </article>
    );
  });
}
export function MapView({ r, inspect }) {
  const [selectedRound, selectRound] = useState(0);
  const revealed = r.rounds.filter((x) => x.revealed);
  const round =
    revealed.find((x) => x.number === selectedRound) || revealed.at(-1);
  const [filter, F] = useState("all");
  if (!round)
    return (
      <Empty title="The map opens at reveal">
        Independent reviews stay sealed until the driver reveals the round.
      </Empty>
    );
  const reviews = round.reviews.filter((v) => !v.restricted),
    cols = r.people.filter((p) => round.expected.includes(p.id));
  const rows = r.evidence
    .filter(
      (e) =>
        e.status !== "Unavailable" &&
        (!round.evidenceIds || round.evidenceIds.includes(e.id)),
    )
    .map((e) => ({
      e,
      refs: reviews
        .filter((v) => v.considered.includes(e.id))
        .map((v) => v.actor),
    }));
  const blocked = round.blockedAtReveal;
  const focus =
    round.focus && rows.find(({ e }) => e.id === round.focus.evidence)?.e;
  const groups = reviewFindings(reviews);
  const changed = !!round.changes?.length;
  const restricted = new Set(
    round.reviews.filter((v) => v.restricted).map((v) => v.actor),
  );
  const missing = new Set(round.missing);
  const singleCount = rows.filter((x) => x.refs.length === 1).length;
  return (
    <>
      <div className="sectionHead mapHeading">
        <h2>Blindspot Map</h2>
        <label className="roundChoice">
          Review round
          <select
            aria-label="Revealed round"
            value={round.number}
            onChange={(e) => selectRound(Number(e.target.value))}
          >
            {revealed.map((x) => (
              <option key={x.number} value={x.number}>
                Round {x.number}
              </option>
            ))}
          </select>
        </label>
      </div>
      <section className="revealLead">
        <div>
          <p className="kicker">
            {round.submitted} of {round.expected.length} contributions submitted
          </p>
          <h2>
            {changed
              ? "What changed in round " + round.number + "?"
              : focus
                ? "Only " +
                  cols
                    .find((p) => p.id === round.focus.actor)
                    ?.name.replace(" (example)", "") +
                  " cited this limit."
                : singleCount +
                  (singleCount === 1 ? " passage has" : " passages have") +
                  " one visible reference."}
          </h2>
          {changed && (
            <>
              <p>Reviewed versions, checked against current criteria.</p>
              <ReviewedChanges room={r} round={round} inspect={inspect} />
              <Btn onClick={() => selectRound(round.changes[0].fromRound)}>
                Review round {round.changes[0].fromRound}
              </Btn>
            </>
          )}
          {!changed && focus && (
            <div className="focusEvidence">
              <Btn onClick={() => inspect(focus)}>{focus.passage}</Btn>
              <p>
                {round.focus.alternative} · {round.focus.criterion}:{" "}
                {String(round.focus.value)} {round.focus.unit},{" "}
                {round.focus.operator === "<="
                  ? "maximum"
                  : round.focus.operator === ">="
                    ? "minimum"
                    : "required value"}{" "}
                {String(round.focus.limit)}.
              </p>
            </div>
          )}
          {!changed && (
            <p>
              {blocked != null
                ? blocked +
                  " of " +
                  round.versions.length +
                  " alternatives breached a confirmed hard constraint at reveal."
                : round.blockedRechecked != null
                  ? round.blockedRechecked +
                    " of " +
                    round.versions.length +
                    " reviewed alternatives breach a hard constraint when rechecked against current criteria."
                  : "Inspect the alternative comparison for the current constraint checks."}
            </p>
          )}
        </div>
      </section>
      <div className="sectionHead">
        <div>
          <h3>Evidence by participant</h3>
          <p>
            Recorded consideration in round {round.number}. Select a passage to
            inspect its source.
          </p>
        </div>
        <select
          aria-label="Filter evidence coverage"
          value={filter}
          onChange={(e) => F(e.target.value)}
        >
          <option value="all">All evidence</option>
          <option value="rare">One or fewer references</option>
        </select>
      </div>
      <div className="tableScroll">
        <table
          className="matrix"
          aria-label={"Evidence references in round " + round.number}
        >
          <thead>
            <tr>
              <th>Evidence</th>
              {cols.map((p) => (
                <th key={p.id}>{p.name.replace(" (example)", "")}</th>
              ))}
              <th>References</th>
            </tr>
          </thead>
          <tbody>
            {rows
              .filter((x) => filter === "all" || x.refs.length < 2)
              .map(({ e, refs }) => (
                <tr
                  key={e.id}
                  className={focus?.id === e.id ? "focusRow" : undefined}
                >
                  <th scope="row">
                    <Btn onClick={() => inspect(e)}>{e.label}</Btn>
                    <small className="matrixPassage">
                      {e.passage.length > 96
                        ? e.passage.slice(0, 96) + "…"
                        : e.passage}
                    </small>
                  </th>
                  {cols.map((p) => (
                    <td key={p.id}>
                      {missing.has(p.id) ? (
                        <span
                          className="mutedCell"
                          aria-label="Missing submission"
                        >
                          —
                        </span>
                      ) : restricted.has(p.id) ? (
                        <span
                          className="mutedCell"
                          aria-label="Restricted assessment"
                        >
                          ◇
                        </span>
                      ) : (
                        <span
                          className={refs.includes(p.id) ? "dot on" : "dot"}
                          aria-label={
                            refs.includes(p.id)
                              ? "Referenced"
                              : "No recorded consideration"
                          }
                        >
                          {refs.includes(p.id) ? "●" : "·"}
                        </span>
                      )}
                    </td>
                  ))}
                  <td>{refs.length}</td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>
      <p className="legend">
        ● Referenced &nbsp; · No recorded consideration.{" "}
        {missing.size > 0 && " — Missing submission."}{" "}
        {restricted.size > 0 && " ◇ Restricted assessment."}{" "}
        {round.reviews.some((v) => v.restricted)
          ? "Restricted assessments omitted from coverage."
          : ""}
      </p>
      <h3>Where perspectives differ</h3>
      <p>{groups.preference}</p>
      {groups.tradeoffs.map((pair, i) => (
        <p key={i}>
          Recorded trade-off disagreement between{" "}
          {pair
            .map((id) => r.people.find((p) => p.id === id)?.name)
            .join(" and ")}
          . Both accepted the same cited evidence and preferred different
          alternatives.
        </p>
      ))}
      <h3>Participant reasoning</h3>
      {round.missing?.length > 0 && (
        <p className="warn">
          Missing contributions from{" "}
          {round.missing
            .map((id) => r.people.find((p) => p.id === id)?.name)
            .join(", ")}
          .
        </p>
      )}
      {round.reviews.map((v) => (
        <article key={v.actor} className="statement">
          <b>{r.people.find((p) => p.id === v.actor)?.name}</b>
          {v.restricted ? (
            <p>Source access required</p>
          ) : (
            <>
              <span>
                {r.alternatives
                  .find((a) => a.id === v.preference)
                  ?.versions.find(
                    (x) =>
                      x.number ===
                      round.versions.find((a) => a.id === v.preference)?.number,
                  )?.name || "Undecided"}
              </span>
              {["reason", "concerns", "assumptions", "missing", "changes"]
                .filter((k) => v[k])
                .map((k) => (
                  <p key={k}>
                    <strong>
                      {
                        {
                          reason: "Reasoning",
                          concerns: "Concern",
                          assumptions: "Assumption",
                          missing: "Evidence gap",
                          changes: "Suggested change",
                        }[k]
                      }
                    </strong>{" "}
                    &nbsp;{v[k]}
                  </p>
                ))}
            </>
          )}
        </article>
      ))}
    </>
  );
}
export function Empty({ title, children }) {
  return (
    <section className="empty">
      <h2>{title}</h2>
      <p>{children}</p>
    </section>
  );
}
export function Comparison({ r, edit, criterion, inspect }) {
  return (
    <>
      <div className="sectionHead">
        <div>
          <h2>Alternative comparison</h2>
          <p>
            Each check follows the confirmed values and their source revisions.
          </p>
        </div>
        {edit && <Btn onClick={edit}>Develop an alternative</Btn>}
      </div>
      <div className="tableScroll">
        <table className="comparison">
          <thead>
            <tr>
              <th>Criteria</th>
              {r.evaluation.map((a) => (
                <th key={a.id}>
                  {a.name}
                  <small>Version {a.version}</small>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {r.criteria.map((c, i) => (
              <tr key={c.id}>
                <th>
                  {c.name}
                  <small>
                    {c.scope} · {c.period} · {c.strength}
                  </small>
                  {c.bounds.map((b, j) => (
                    <Btn
                      className="text"
                      key={j}
                      onClick={() =>
                        inspect(r.evidence.find((e) => e.id === b.evidence))
                      }
                    >
                      Threshold source
                    </Btn>
                  ))}
                </th>
                {r.evaluation.map((a) => (
                  <td key={a.id}>
                    <Status value={a.cells[i].state} />
                    <small>{a.cells[i].detail}</small>
                    {last(r.alternatives.find((x) => x.id === a.id))
                      .claims.find((x) => x.criterion === c.id)
                      ?.parts.map((p, j) => (
                        <Btn
                          key={j}
                          className="text"
                          onClick={() =>
                            inspect(r.evidence.find((e) => e.id === p.evidence))
                          }
                        >
                          {p.restricted
                            ? "Unavailable"
                            : p.label
                              ? p.label + " · " + p.value
                              : "Plan source"}
                        </Btn>
                      ))}
                  </td>
                ))}
              </tr>
            ))}
            <tr>
              <th>Supported hard constraints</th>
              {r.evaluation.map((a) => (
                <td key={a.id}>
                  <Status value={a.feasibility} />
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
      {criterion && <Btn onClick={criterion}>Configure a criterion</Btn>}
      <h3>Version history</h3>
      {r.alternatives.map((a) => (
        <details key={a.id}>
          <summary>
            {last(a).name} · {a.versions.length} versions
          </summary>
          {a.versions.map((v) => (
            <p key={v.number}>
              <b>
                v{v.number} · {v.name}
              </b>{" "}
              &nbsp;{v.change} {v.assumptions} {v.tradeoffs}
            </p>
          ))}
        </details>
      ))}
    </>
  );
}
export function Status({ value }) {
  let tone = ["Satisfied", "Feasible", "Reviewed", "Published"].includes(value)
    ? "good"
    : ["Violated", "Blocked", "Contradiction"].includes(value)
      ? "bad"
      : ["Unknown", "Unresolved", "Preference missed", "Changed"].includes(
            value,
          )
        ? "attention"
        : "neutral";
  return <span className={"status " + tone}>{value}</span>;
}
