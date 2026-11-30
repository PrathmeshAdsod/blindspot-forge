import React, { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { invoke, router } from "@forge/bridge";
import "./style.css";
import {
  Field,
  Form,
  Btn,
  Input,
  Area,
  CriterionForm,
  AlternativeForm,
  ReviewForm,
  EvidenceSelect,
  last,
} from "./forms.jsx";
import {
  Create,
  Discovery,
  MapView,
  Empty,
  Comparison,
  Status,
} from "./context.jsx";
function Lens({ mini = false }) {
  return (
    <span aria-hidden="true" className={mini ? "lens mini" : "lens"}>
      <i />
      <i />
      <i />
      <i />
    </span>
  );
}
function Dialog({ title, close, children }) {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog ref={ref} onCancel={close} aria-label={title}>
      <header>
        <h2>{title}</h2>
        <Btn aria-label="Close dialog" onClick={close}>
          ×
        </Btn>
      </header>
      {children}
    </dialog>
  );
}
const headings = {
  addendum: "Publish a decision addendum",
  create: "Create a decision room",
  launch: "European launch example",
  archive: "Archive service example",
  evidence: "Find organizational evidence",
  criterion: "Confirm a constraint or preference",
  revise: "Develop an alternative",
  assess: "Independent assessment",
  reveal: "Reveal this round",
  inspect: "Evidence inspector",
  concern: "Open a concern",
  work: "Create Jira follow-up",
  close: "Review a resolution",
  approve: "Record the decision",
  publish: "Publish to Confluence",
};
function App() {
  const [rooms, R] = useState([]),
    [room, U] = useState(null),
    [tab, T] = useState("Evidence"),
    [modal, M] = useState(""),
    [selection, S] = useState(null),
    [options, O] = useState({ spaces: [], types: [] }),
    [busy, B] = useState(false),
    [error, E] = useState(""),
    [msg, G] = useState(""),
    [loaded, L] = useState(false),
    [project, P] = useState("");
  const pending = useRef(0),
    seedLock = useRef(false);
  async function call(action, data = {}) {
    pending.current++;
    B(true);
    E("");
    try {
      const { result, error } = await invoke("workspace", { action, data });
      if (error) throw Error(error);
      return result;
    } catch (e) {
      E(e.message || "The request could not finish. Try refreshing.");
      return null;
    } finally {
      if (!--pending.current) B(false);
    }
  }
  async function list() {
    const res = await call("list");
    if (res) {
      R(res.rooms);
      P(res.project);
    }
    L(true);
  }
  useEffect(() => {
    list();
  }, []);
  async function open(n, choose = true) {
    const r = await call("get", { number: n });
    if (r) {
      U(r);
      if (choose)
        T(
          r.round?.revealed
            ? "Blindspot Map"
            : r.phase === "Independent review"
              ? "Independent review"
              : "Evidence",
        );
    }
    return r;
  }
  async function opts() {
    const res = await call("options");
    if (res) {
      O(res);
      if (res.notice) E(res.notice);
    }
    return res;
  }
  async function dialog(name, item) {
    E("");
    G("");
    S(item || null);
    M(name);
    if (["launch", "archive", "work", "publish", "evidence"].includes(name))
      await opts();
  }
  async function send(action, d = {}) {
    const res = await call(action, {
      ...d,
      number: room.number,
      revision: room.revision,
      request: crypto.randomUUID(),
    });
    if (res) {
      M("");
      const r = await open(room.number, false);
      if (r) {
        if (action === "reveal") T("Blindspot Map");
        if (action === "start" || action === "assessment")
          T("Independent review");
        if (
          action === "revise" ||
          action === "sampleRevision" ||
          action === "criterion" ||
          action === "bound"
        )
          T("Alternatives");
        if (action === "approve" || action === "publish") T("Decision");
      }
      G("Saved to the decision room.");
    }
    return res;
  }
  async function seed(n, initial) {
    if (seedLock.current) return;
    seedLock.current = true;
    try {
      const r = initial || (await open(n));
      if (!r?.setup) return;
      let revision = r.revision;
      for (let i = 0; i < r.setup.remaining; i++) {
        const out = await call("seed", {
          number: n,
          revision,
          request: crypto.randomUUID(),
        });
        if (!out) return;
        if (!out.remaining) break;
        revision = out.revision;
        U({ ...r, revision, setup: { remaining: out.remaining } });
      }
      const ready = await open(n, false);
      if (ready && !ready.setup) {
        T("Independent review");
        G("Example source records and labeled assessments are ready.");
      }
    } finally {
      seedLock.current = false;
    }
  }
  async function created(n, sample) {
    M("");
    await list();
    const r = await open(n);
    if (r && sample) await seed(n, r);
  }
  const r = room,
    editable = r && ["Prepare", "Revealed"].includes(r.phase),
    driver = r?.driver === r?.actor,
    approver = r?.approver === r?.actor,
    writer = r && r.people.find((p) => p.id === r.actor)?.role !== "Informed";
  const show = (name, item) => () => dialog(name, item);
  const inspect = async (e) => {
    dialog("inspect");
    const result = await call("inspectEvidence", {
      number: r.number,
      id: e.id,
    });
    if (result) S({ ...result.selected, related: result.related });
  };
  const notice = (
    <>
      {error && (
        <div className="error" role="alert">
          {error}
        </div>
      )}
      {busy && (
        <p className="busy" role="status">
          Working…
        </p>
      )}
    </>
  );
  return (
    <main aria-busy={busy}>
      <header className="appbar">
        <div className="brand">
          <Lens mini /> Blindspot
        </div>
        <span>Decision rooms</span>
        {r ? (
          <Btn
            disabled={busy}
            onClick={async () => {
              U(null);
              M("");
              G("");
              await list();
            }}
          >
            All rooms
          </Btn>
        ) : (
          <span className="project">{project}</span>
        )}
      </header>
      {!modal && notice}
      {msg && !modal && (
        <div role="status" className="message">
          {msg}
        </div>
      )}
      {!r ? (
        <>
          <section className="welcome">
            <div>
              <p className="kicker">Collaborative decision intelligence</p>
              <h1>What does your team know that you don’t?</h1>
              <p>
                Gather independent perspectives, reveal overlooked evidence and
                develop a choice your team can stand behind.
              </p>
              <Btn className="primary" onClick={show("create")}>
                Create a decision room
              </Btn>
            </div>
            <div className="illustration">
              <Lens />
            </div>
          </section>
          <section className="sectionHead">
            <h2>Your decision rooms</h2>
            <Btn onClick={list}>Refresh</Btn>
          </section>
          {!loaded ? (
            <p>Loading rooms…</p>
          ) : rooms.length ? (
            rooms.map((x) => (
              <button
                className="roomRow"
                key={x.number}
                disabled={busy}
                onClick={() => open(x.number)}
              >
                <span>Room {x.number}</span>
                <strong>{x.question}</strong>
                <span>Open ↗</span>
              </button>
            ))
          ) : (
            <p>Rooms you create or join in this Jira project appear here.</p>
          )}
          <section className="examples">
            <div>
              <h3>Try a fictional decision</h3>
              <p>
                Explore a complete review using real Jira and Confluence
                records.
              </p>
            </div>
            <Btn onClick={show("launch")}>European market launch</Btn>
            <Btn onClick={show("archive")}>Archive service selection</Btn>
          </section>
        </>
      ) : (
        <>
          <section
            className={
              "roomHero" + (tab === "Blindspot Map" ? " compactRoom" : "")
            }
          >
            <div>
              <p className="kicker">
                {r.project} / Room {r.number}
                {r.example ? " / Fictional example" : ""}
              </p>
              <h1>{r.question}</h1>
              {tab !== "Blindspot Map" && <p>{r.objective}</p>}
            </div>
            <div className="phase">
              <Lens mini />
              <strong>{r.phase}</strong>
              <span>
                {r.round ? "Round " + r.round.number : "Room preparation"}
                {r.deadline ? " · Due " + r.deadline : ""}
              </span>
            </div>
          </section>
          <div className="bar">
            <nav aria-label="Room workspace">
              {[
                "Evidence",
                "Independent review",
                "Blindspot Map",
                "Alternatives",
                "Resolution",
                "Decision",
              ].map((x) => (
                <button
                  key={x}
                  aria-current={tab === x ? "page" : undefined}
                  onClick={() => T(x)}
                >
                  {x}
                </button>
              ))}
            </nav>
            <Btn disabled={busy} onClick={() => open(r.number, false)}>
              Refresh
            </Btn>
          </div>
          {r.setup ? (
            <Empty title="Preparing the example">
              <span>
                {r.setup.remaining} provisioning steps remain. Each step saves
                its progress.
              </span>{" "}
              <Btn disabled={busy} onClick={() => seed(r.number, r)}>
                Resume setup
              </Btn>
            </Empty>
          ) : (
            <>
              {tab === "Evidence" && (
                <>
                  <div className="sectionHead">
                    <div>
                      <h2>Evidence library</h2>
                      <p>Confirmed passages with their source and revision.</p>
                    </div>
                    <Btn className="primary" onClick={show("evidence")}>
                      {editable && writer
                        ? "Find evidence"
                        : "Explore connected sources"}
                    </Btn>
                  </div>
                  {!r.evidence.length && (
                    <p>
                      Start with a Jira work item or a published Confluence
                      page.
                    </p>
                  )}
                  {r.evidence.map((e) => (
                    <button
                      className="evidenceRow"
                      key={e.id}
                      onClick={() => inspect(e)}
                    >
                      <span className="ref">{e.id.toUpperCase()}</span>
                      <strong>
                        {e.label}
                        <small>{e.title || "Source access required"}</small>
                      </strong>
                      <Status value={e.status} />
                    </button>
                  ))}
                  {driver && r.needsLinkRepair && (
                    <Btn onClick={() => send("repairLinks")}>
                      Repair example source links
                    </Btn>
                  )}
                  <details>
                    <summary>Decision roles and authority</summary>
                    {r.people.map((p) => (
                      <p key={p.id}>
                        {p.name} · {p.role}
                        {p.id === r.approver && p.role !== "Approver"
                          ? " / Approver"
                          : ""}
                      </p>
                    ))}
                  </details>
                </>
              )}
              {tab === "Independent review" && (
                <section>
                  <div className="sectionHead">
                    <h2>Independent review</h2>
                    {driver && r.phase === "Prepare" && (
                      <Btn
                        className="primary"
                        disabled={busy}
                        onClick={() => send("start")}
                      >
                        Start review round
                      </Btn>
                    )}
                  </div>
                  {r.phase === "Independent review" ? (
                    <div className="reviewPanel">
                      <span className="kicker">Round {r.round.number}</span>
                      <h2>
                        {r.round.submitted} of {r.round.expected.length}{" "}
                        assessments sealed.
                      </h2>
                      <p>
                        Only you can read your draft. Submitted assessments open
                        together when the driver reveals the round.
                      </p>
                      <div className="tools">
                        {writer && !r.round.own?.submitted && (
                          <Btn className="primary" onClick={show("assess")}>
                            {r.round.own
                              ? "Continue my draft"
                              : "Record my assessment"}
                          </Btn>
                        )}
                        {r.round.own?.submitted && (
                          <Status value="My assessment sealed" />
                        )}
                        {driver && (
                          <Btn onClick={show("reveal")}>Reveal round</Btn>
                        )}
                      </div>
                    </div>
                  ) : (
                    <p>
                      {r.phase === "Prepare"
                        ? "Prepare evidence, criteria and alternatives, then start a sealed round."
                        : "The latest completed round is available in the Blindspot Map."}
                    </p>
                  )}
                </section>
              )}
              {tab === "Blindspot Map" && <MapView r={r} inspect={inspect} />}
              {tab === "Alternatives" && (
                <>
                  <Comparison
                    r={r}
                    inspect={inspect}
                    edit={editable && writer ? show("revise") : null}
                    criterion={editable && driver ? show("criterion") : null}
                  />
                  {r.example === "launch" &&
                    driver &&
                    r.phase === "Revealed" &&
                    !r.alternatives.some((a) =>
                      last(a).name.includes("shared creative"),
                    ) && (
                      <section className="examples">
                        <div>
                          <h3>Investigate a revised production estimate</h3>
                          <p>
                            Retrieve the fictional Finance confirmation and
                            model the shared creative campaign.
                          </p>
                        </div>
                        <Btn onClick={() => send("sampleRevision")}>
                          Develop staged launch
                        </Btn>
                      </section>
                    )}
                </>
              )}
              {tab === "Resolution" && (
                <>
                  <div className="sectionHead">
                    <div>
                      <h2>Concerns and follow-up</h2>
                      <p>Close a concern after reviewing the evidence.</p>
                    </div>
                    {writer && !r.record && (
                      <Btn onClick={show("concern")}>Open a concern</Btn>
                    )}
                  </div>
                  {!r.concerns.length && (
                    <p>No concerns have been logged for resolution.</p>
                  )}
                  {r.concerns.map((c) => (
                    <article key={c.id} className="statement">
                      <b>{c.title}</b>
                      <Status value={c.status} />
                      <p>{c.resolution}</p>
                      <div className="tools">
                        {r.receipts[c.id] ? (
                          <Btn onClick={() => router.open(r.receipts[c.id])}>
                            Open Jira follow-up
                          </Btn>
                        ) : (
                          writer &&
                          c.status === "Open" &&
                          !r.record && (
                            <Btn onClick={show("work", c)}>
                              Create Jira follow-up
                            </Btn>
                          )
                        )}
                        {driver && c.status === "Open" && !r.record && (
                          <Btn onClick={show("close", c)}>
                            Review resolution
                          </Btn>
                        )}
                      </div>
                    </article>
                  ))}
                </>
              )}
              {tab === "Decision" && (
                <>
                  <h2>Decision record</h2>
                  {r.record ? (
                    <article className="reviewPanel">
                      <Status value={r.phase} />
                      <h2>
                        {
                          r.alternatives
                            .find((a) => a.id === r.record.alternative)
                            ?.versions.find(
                              (v) => v.number === r.record.version,
                            )?.name
                        }
                      </h2>
                      <p>{r.record.rationale}</p>
                      <p>
                        {r.record.conditions} {r.record.exception}
                      </p>
                      {r.record.pagePath && approver && (
                        <Btn onClick={show("addendum")}>Add approved note</Btn>
                      )}{" "}
                      {r.record.pageVersion && (
                        <p>Confluence version {r.record.pageVersion}</p>
                      )}
                      {r.record.pagePath ? (
                        <Btn onClick={() => router.open(r.record.pagePath)}>
                          Open Confluence record
                        </Btn>
                      ) : (
                        approver &&
                        r.phase === "Approved" && (
                          <Btn onClick={show("publish")}>
                            Review publication
                          </Btn>
                        )
                      )}
                    </article>
                  ) : (
                    <>
                      <p>
                        The approver can record a decision after the current
                        alternatives have been independently reviewed and
                        revealed.
                      </p>
                      {approver && r.phase === "Revealed" && (
                        <Btn className="primary" onClick={show("approve")}>
                          Record decision
                        </Btn>
                      )}
                    </>
                  )}
                </>
              )}
            </>
          )}
        </>
      )}
      {modal && (
        <Dialog title={headings[modal]} close={() => M("")}>
          {notice}
          <fieldset disabled={busy} className="dialogBody">
            {["create", "launch", "archive"].includes(modal) && (
              <Create
                call={call}
                created={created}
                options={options}
                example={modal === "create" ? "" : modal}
                busy={busy}
              />
            )}
            {modal === "evidence" && (
              <Discovery
                r={r}
                call={call}
                send={send}
                options={options}
                editable={editable && writer}
              />
            )}
            {modal === "criterion" && <CriterionForm room={r} send={send} />}
            {modal === "revise" && <AlternativeForm room={r} send={send} />}
            {modal === "assess" && <ReviewForm r={r} send={send} />}
            {modal === "inspect" && selection && (
              <>
                <Status value={selection.status} />
                <h3>{selection.label}</h3>
                {selection.passage && (
                  <>
                    <blockquote>{selection.passage}</blockquote>
                    {selection.related.length > 0 && (
                      <details className="sourceContext">
                        <summary>
                          Other captured passages from this revision (
                          {selection.related.length})
                        </summary>
                        {selection.related.map((e) => (
                          <blockquote key={e.id}>{e.passage}</blockquote>
                        ))}
                      </details>
                    )}
                    <p>
                      {selection.title} · Captured revision {selection.version}{" "}
                      · Current revision {selection.liveVersion}
                    </p>
                    <p>
                      {selection.origin} · Source author{" "}
                      {r.people.find((p) => p.id === selection.author)?.name ||
                        selection.author ||
                        "unavailable"}
                    </p>
                    <Btn onClick={() => router.open(selection.path)}>
                      Open source
                    </Btn>
                  </>
                )}
              </>
            )}
            {modal === "reveal" && (
              <Form
                label="Reveal submitted assessments"
                submit={(d) =>
                  send("reveal", { incomplete: d.incomplete === "on" })
                }
              >
                <p>
                  {r.round.submitted} of {r.round.expected.length} participants
                  submitted. Revealing closes this round.
                </p>
                {r.round.submitted < r.round.expected.length && (
                  <label className="check">
                    <input type="checkbox" required name="incomplete" />
                    Record missing contributions and reveal this incomplete
                    round.
                  </label>
                )}
              </Form>
            )}
            {modal === "concern" && (
              <Form label="Save concern" submit={(d) => send("concern", d)}>
                <Input label="What needs resolution?" name="title" required />
              </Form>
            )}
            {modal === "close" && (
              <Form
                label="Confirm reviewed resolution"
                submit={(d) => send("close", { ...d, id: selection.id })}
              >
                <Input
                  label="Resolution and reviewer finding"
                  name="resolution"
                  required
                />
                <Field label="Confirmed evidence">
                  <EvidenceSelect name="evidence" items={r.evidence} />
                </Field>
              </Form>
            )}
            {modal === "work" && (
              <Form
                label="Approve and create Jira work item"
                submit={(d) =>
                  send("work", { ...d, id: selection.id, confirm: true })
                }
              >
                <Input
                  label="Jira summary visible to project members"
                  name="title"
                  required
                  defaultValue={selection.title}
                />
                <Field label="Issue type">
                  <select
                    name="issueType"
                    required
                    defaultValue={
                      options.types.find((t) => t.name === "Task")?.id
                    }
                  >
                    {options.types
                      .filter((x) => !x.subtask)
                      .map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))}
                  </select>
                </Field>
                <Input
                  label="Related Jira work item (optional)"
                  name="related"
                  placeholder="PROJECT-12"
                />
              </Form>
            )}
            {modal === "approve" && (
              <Form label="Approve decision" submit={(d) => send("approve", d)}>
                <Field label="Chosen alternative">
                  <select name="alternative">
                    {r.evaluation.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name} · {a.feasibility}
                      </option>
                    ))}
                  </select>
                </Field>
                <Input label="Approval rationale" name="rationale" required />
                <Area
                  label="Conditions and responsibilities"
                  name="conditions"
                />
                <Area
                  label="Exception for blocked or unresolved choice"
                  name="exception"
                />
              </Form>
            )}
            {modal === "addendum" && (
              <Form
                label="Publish addendum"
                submit={(d) =>
                  send("addendum", {
                    ...d,
                    pageVersion: r.record.pageVersion,
                    confirm: true,
                  })
                }
              >
                <p>
                  This will append to Confluence version {r.record.pageVersion}{" "}
                  under the existing page permissions.
                </p>
                <Area label="Approved addendum" name="message" required />
                <label className="check">
                  <input type="checkbox" required />I approve the addendum for
                  this page’s audience.
                </label>
              </Form>
            )}
            {modal === "publish" && (
              <Form
                label="Publish approved text"
                submit={(d) => send("publish", { ...d, confirm: true })}
              >
                <p>
                  Review the exact title and text for everyone who can read the
                  destination space. Add only cleared summaries and links.
                </p>
                <Field label="Destination space">
                  <select name="space" required>
                    {options.spaces.map((s) => (
                      <option value={s.id} key={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </Field>
                <Input
                  label="Public-facing title"
                  name="title"
                  required
                  defaultValue={r.question}
                />
                <PublicationText room={r} />
                <label className="check">
                  <input type="checkbox" required />I approve this wording for
                  the destination audience.
                </label>
              </Form>
            )}
          </fieldset>
        </Dialog>
      )}
    </main>
  );
}
function PublicationText({ room: r }) {
  const [draft, setDraft] = useState(() => publication(r));
  const [inserted, setInserted] = useState(false);
  const addDetail = () => {
    const lines = [
      "Alternative history",
      ...r.alternatives.map((a) =>
        a.versions
          .map((v) => "v" + v.number + " " + v.name + " — " + v.change)
          .join(" / "),
      ),
      "Constraint checks",
      ...r.evaluation.flatMap((a) =>
        a.cells.map(
          (cell) =>
            a.name +
            " / " +
            r.criteria.find((c) => c.id === cell.criterion).name +
            " / " +
            cell.state +
            " / " +
            cell.detail,
        ),
      ),
      "Recorded evidence coverage",
      ...r.coverage
        .filter((x) => x.actors.length <= 1)
        .map(
          (x) =>
            r.evidence.find((e) => e.id === x.id).label +
            " — " +
            x.actors.length +
            " references in the final round",
        ),
      "Review contributions",
      ...(r.round?.reviews || [])
        .filter((v) => !v.restricted)
        .map(
          (v) =>
            r.people.find((p) => p.id === v.actor).name +
            " — " +
            (v.reason || "No reasoning entered."),
        ),
      "Resolution",
      ...r.concerns
        .filter((c) => c.status !== "Restricted")
        .map(
          (c) =>
            c.title +
            " — " +
            c.status +
            (c.resolution ? " — " + c.resolution : "") +
            (r.receipts[c.id] ? " — " + r.receipts[c.id] : ""),
        ),
    ];
    setDraft(draft + "\n\n" + lines.join("\n"));
    setInserted(true);
  };
  return (
    <>
      <Btn disabled={inserted} onClick={addDetail}>
        Include room details for editorial review
      </Btn>
      <Area
        label="Approved publication text"
        name="summary"
        rows="12"
        required
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
      />
    </>
  );
}
function publication(r) {
  const rec = r.record;
  return [
    r.question,
    "Decision: " +
      r.evaluation.find((a) => a.id === rec.alternative).name +
      " (v" +
      rec.version +
      ")",
    "Rationale: " + rec.rationale,
    "Decision round: " + rec.round,
    "Alternatives considered: " + r.evaluation.map((a) => a.name).join(" / "),
    "Conditions and responsibilities: " + (rec.conditions || "None recorded"),
    "Exceptions: " + (rec.exception || "None recorded"),
    "Outstanding concerns: " +
      r.concerns.filter((c) => c.status === "Open").length,
    "Reviewed resolutions: " +
      r.concerns.filter((c) => c.status === "Reviewed").length,
  ].join("\n");
}
createRoot(document.getElementById("root")).render(<App />);
