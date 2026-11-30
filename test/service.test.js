import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { service } from "../src/service.js";
const ctx = { project: "101", cloud: "site", account: "owner" };
function fixtures() {
  const db = new Map(),
    files = new Map(),
    counter = {
      work: 0,
      pages: 0,
      reads: 0,
      requests: 0,
      kvsRead: 0,
      kvsWrite: 0,
    },
    cache = new Map();
  let block = false;
  const store = {
    meter: async (kind) => {
      if (kind === "requests") counter.requests++;
      if (block) throw Error("Quota exhausted");
    },
    load: async (k) => {
      const value = db.get(k);
      counter.kvsRead += value
        ? Buffer.byteLength(JSON.stringify(value))
        : 1000;
      return structuredClone(value);
    },
    commit: async (entries) => {
      for (const [k, rev] of entries)
        assert.equal(db.get(k)?.revision || 0, rev, "CAS mismatch");
      for (const [k, rev, data] of entries) {
        const value = { revision: rev + 1, data };
        counter.kvsWrite += Buffer.byteLength(JSON.stringify(value));
        db.set(k, structuredClone(value));
      }
    },
    cacheWrite: async (k, v) => cache.set(k, v),
    cacheRead: async (k) => cache.get(k),
  };
  const port = {
    siteOrigin: async () => "https://demo.atlassian.net",
    project: async (id) => ({
      id,
      key: "LAB",
      self: "https://demo.atlassian.net/rest/api/3/project/" + id,
    }),
    me: async () => ({ accountId: "owner", displayName: "Decision driver" }),
    user: async (id) => ({
      active: true,
      accountType: "atlassian",
      displayName: id,
    }),
    adf: (s) => s,
    escape: (s) => s,
    checkFields: async () => {},
    createIssue: async (fields) => {
      counter.work++;
      let id = String(100 + counter.work);
      files.set("jira" + id, {
        id,
        kind: "jira",
        version: "1",
        path: "/browse/LAB-" + counter.work,
        title: fields.summary,
        author: "fixture",
        passages: ["Test issue"],
      });
      return { id };
    },
    findIssue: async () => null,
    linkPage: async () => {},
    linkWork: async () => {},
    createPage: async (space, title, html) => {
      counter.pages++;
      let id = String(200 + counter.pages);
      files.set("wiki" + id, {
        id,
        kind: "wiki",
        version: "1",
        path: "/wiki/pages/" + id,
        title,
        author: "fixture",
        passages: [...html.matchAll(/<p>(.*?)<\/p>/g)].map((x) => x[1]),
      });
      return { id };
    },
    findPage: async () => null,
    source: async (ref) => {
      counter.reads++;
      const d = files.get(ref.kind + ref.id);
      if (!d) throw Object.assign(Error("Forbidden"), { status: 403 });
      return structuredClone(d);
    },
    discover: async () => ({
      origin: "Teamwork Graph",
      items: [{ id: "101", kind: "jira", title: "Seed" }],
    }),
    search: async () => ({ origin: "Jira REST", items: [] }),
  };
  const app = service(port, store),
    call = (a, d = {}, c = ctx) => app.dispatch(a, d, c);
  async function seed(example) {
    const { number } = await call("create", {
      example,
      request: randomUUID(),
      space: "99",
      issueType: "88",
    });
    let r = await call("get", { number });
    while (r.setup) {
      await call("seed", {
        number,
        revision: r.revision,
        request: randomUUID(),
      });
      r = await call("get", { number });
    }
    return r;
  }
  async function op(r, a, d = {}) {
    await call(a, {
      number: r.number,
      revision: r.revision,
      request: randomUUID(),
      ...d,
    });
    return call("get", { number: r.number });
  }
  return {
    db,
    store,
    files,
    counter,
    port,
    call,
    seed,
    op,
    block: () => (block = true),
  };
}
for (const scenario of ["launch", "archive"])
  test(
    scenario +
      " fixture writes retrieved records, private reveal and deterministic constraints",
    async () => {
      const f = fixtures();
      let r = await f.seed(scenario);
      assert.equal(r.round.reviews.length, 0);
      assert.equal(r.round.own, null);
      assert.equal(r.coverage.length, 0);
      assert.equal(f.counter.work, 1);
      assert.equal(f.counter.pages, scenario === "launch" ? 5 : 2);
      assert.deepEqual(
        r.evaluation.map((a) => a.feasibility),
        scenario === "launch"
          ? ["Blocked", "Blocked", "Blocked"]
          : ["Blocked", "Feasible"],
      );
      await assert.rejects(
        f.call("get", { number: r.number }, { ...ctx, account: "intruder" }),
        /private/,
      );
      await assert.rejects(
        f.call("get", { number: r.number }, { ...ctx, project: "102" }),
        /unavailable/,
      );
      r = await f.op(r, "reveal", { incomplete: true });
      assert.equal(r.round.reviews.length, scenario === "launch" ? 4 : 2);
      assert.deepEqual(r.round.missing, ["owner"]);
      if (scenario === "launch") {
        assert.deepEqual(
          r.evaluation.map((a) =>
            a.cells
              .filter((c) => c.state === "Violated")
              .map((c) => c.criterion),
          ),
          [["c2"], ["c1"], ["c4"]],
        );
        assert.equal(r.coverage.find((c) => c.id === "e2").actors.length, 1);
        assert.equal(r.round.focus.evidence, "e2");
        assert.equal(r.round.focus.value, 8);
        assert.equal(r.round.focus.limit, 5);
        assert.equal(r.round.blockedRechecked, 3);
        r = await f.op(r, "sampleRevision");
        assert.equal(r.evaluation[1].cells[0].actual, 73000);
        assert.equal(r.evaluation[1].feasibility, "Feasible");
        assert.equal(r.round.blockedRechecked, 3);
        assert.equal(r.phase, "Prepare");
        r = await f.op(r, "start");
        r = await f.op(r, "assessment", {
          round: 2,
          preference: "a2",
          considered: ["e1"],
          submitted: true,
        });
        r = await f.op(r, "reveal", { incomplete: true });
      }
      r = await f.op(r, "concern", { title: "Confirm scope" });
      const work = {
        number: r.number,
        revision: r.revision,
        request: randomUUID(),
        id: "q1",
        title: "Confirm scope",
        issueType: "88",
        confirm: true,
      };
      await f.call("work", work);
      await f.call("work", work);
      assert.equal(f.counter.work, 2);
      r = await f.call("get", { number: r.number });
      assert.ok(r.receipts.q1);
      assert.equal(r.concerns[0].status, "Open");
      r = await f.op(r, "close", {
        id: "q1",
        resolution: "Reviewed the source",
        evidence: "e1",
      });
      r = await f.op(r, "approve", {
        alternative: "a2",
        rationale: "Current requirements are satisfied",
      });
      r = await f.op(r, "publish", {
        title: "Approved choice",
        summary: "A cleared summary for the designated audience.",
        space: "99",
        confirm: true,
      });
      assert.equal(r.phase, "Published");
      assert.ok(r.record.pagePath);
      if (process.env.BLINDSPOT_MEASURE === "1")
        console.log("WORKLOAD", scenario, JSON.stringify(f.counter));
      const original = r.evidence[0];
      f.files.get("wiki" + original.ref).version = "2";
      r = await f.call("get", { number: r.number });
      assert.equal(r.evidence[0].status, "Changed");
      f.files.delete("wiki" + original.ref);
      r = await f.call("get", { number: r.number });
      assert.equal(r.evidence[0].passage, undefined);
      assert.equal(r.criteria[0].bounds[0].value, undefined);
      assert.equal(r.evaluation[0].cells[0].state, "Unknown");
      assert.ok(!JSON.stringify(r).includes(original.passage));
    },
  );
test("manual onboarding and one-way review ownership with two authorized principals", async () => {
  const f = fixtures();
  assert.equal((await f.call("list")).rooms.length, 0);
  const request = randomUUID(),
    payload = {
      request,
      question: "Which desk schedule?",
      alternatives: ["Morning", "Evening"],
      participants: [{ id: "sam", name: "Ignored", role: "Contributor" }],
    };
  assert.deepEqual(
    await f.call("create", payload),
    await f.call("create", payload),
  );
  let r = await f.call("get", { number: 1 });
  r = await f.op(r, "start");
  await f.call(
    "assessment",
    {
      number: 1,
      revision: r.revision,
      round: 1,
      preference: "a1",
      considered: [],
      reason: "Hidden first choice",
      actor: "owner",
      submitted: true,
      request: randomUUID(),
    },
    { ...ctx, account: "sam" },
  );
  let driver = await f.call("get", { number: 1 });
  assert.ok(!JSON.stringify(driver).includes("Hidden first choice"));
  await f.call("assessment", {
    number: 1,
    revision: r.revision,
    round: 1,
    preference: "a2",
    considered: [],
    reason: "Independent choice",
    submitted: true,
    request: randomUUID(),
  });
  driver = await f.call("get", { number: 1 });
  driver = await f.op(driver, "reveal", { incomplete: false });
  assert.equal(driver.round.reviews.length, 2);
  assert.deepEqual(driver.round.missing, []);
  f.block();
  await assert.rejects(f.call("get", { number: 1 }), /Quota/);
});
test("lost Jira create response reconciles by marker without a second create", async () => {
  const f = fixtures();
  let r = await f.seed("archive");
  r = await f.op(r, "concern", { title: "Validate restoration" });
  const create = f.port.createIssue;
  let saved;
  f.port.createIssue = async (fields) => {
    saved = await create(fields);
    throw Error("Response interrupted");
  };
  f.port.findIssue = async () => null;
  const d = {
    number: r.number,
    revision: r.revision,
    request: randomUUID(),
    id: "q1",
    title: "Validate restoration",
    issueType: "88",
    confirm: true,
  };
  await assert.rejects(f.call("work", d), /interrupted/);
  await assert.rejects(f.call("work", d), /unconfirmed/);
  assert.equal(f.counter.work, 2);
  f.port.findIssue = async () => saved;
  await f.call("work", d);
  assert.equal(f.counter.work, 2);
  assert.ok((await f.call("get", { number: r.number })).receipts.q1);
});
test("simultaneous authorized first submissions both survive a compare-and-set collision", async () => {
  const f = fixtures();
  await f.call("create", {
    request: randomUUID(),
    question: "Select schedule",
    alternatives: ["Morning", "Evening"],
    participants: [{ id: "sam", name: "Sam", role: "Contributor" }],
  });
  let r = await f.call("get", { number: 1 });
  r = await f.op(r, "start");
  const commit = f.store.commit;
  f.store.commit = async (rows) => {
    if (rows.some(([k, rev]) => (f.db.get(k)?.revision || 0) !== rev))
      throw Object.assign(Error("race"), { code: "REVISION_CONFLICT" });
    return commit(rows);
  };
  const d = {
    number: 1,
    revision: r.revision,
    round: 1,
    considered: [],
    submitted: true,
  };
  await Promise.all([
    f.call("assessment", { ...d, preference: "a1", request: randomUUID() }),
    f.call(
      "assessment",
      { ...d, preference: "a2", request: randomUUID() },
      { ...ctx, account: "sam" },
    ),
  ]);
  r = await f.call("get", { number: 1 });
  assert.equal(r.round.submitted, 2);
  assert.equal(r.round.reviews.length, 0);
  r = await f.op(r, "reveal", { incomplete: false });
  assert.equal(r.round.reviews.length, 2);
});
test("stale addendum never bypasses page version or approver", async () => {
  const f = fixtures();
  let r = await f.seed("archive");
  r = await f.op(r, "reveal", { incomplete: true });
  r = await f.op(r, "approve", { alternative: "a2", rationale: "Confirmed" });
  r = await f.op(r, "publish", {
    title: "Selection",
    summary: "Publish the checked selection.",
    space: "99",
    confirm: true,
  });
  f.port.appendRecord = async (id, version, message) => {
    const doc = f.files.get("wiki" + id);
    if (Number(doc.version) !== version) throw Error("Page changed");
    doc.passages.push(message);
    doc.version = String(version + 1);
  };
  r = await f.op(r, "addendum", {
    message: "Reviewed follow-up ownership.",
    pageVersion: 1,
    confirm: true,
  });
  assert.equal(r.record.pageVersion, "2");
  await assert.rejects(
    f.op(r, "addendum", {
      message: "Old page version",
      pageVersion: 1,
      confirm: true,
    }),
    /Page changed/,
  );
});
