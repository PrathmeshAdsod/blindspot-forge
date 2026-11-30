import { z } from "zod";
import { createHash, randomUUID } from "node:crypto";
import {
  makeRoom,
  member,
  writer,
  driver,
  editable,
  changed,
  start,
  assess,
  reveal,
  approve,
  addCriterion,
  addBound,
  revise,
  getById,
  compare,
  evaluateVersion,
  coverage,
  projectRound,
  latest,
  roundOf,
  requireThat,
  text,
  note,
  key,
  refSchema,
} from "./domain.js";
import { examples } from "./demo.js";
const hash = (s) => createHash("sha256").update(s).digest("hex").slice(0, 24);
const stamp = () => new Date().toISOString();
const integerId = z.string().regex(/^[1-9]\d{0,18}$/);
const shortId = z.number().int().min(1).max(24);
const rid = (p, n) => "project-" + p + "-room-" + n;
const isConsent = (e) =>
  /NEEDS_AUTHENTICATION/.test(String(e.code) + e.message);
function addEvidence(r, actor, doc, index, label, origin) {
  const passage = doc.passages[index];
  requireThat(!!passage, "Select a current passage.");
  const duplicate = r.evidence.find(
    (e) =>
      e.kind === doc.kind &&
      e.ref === doc.id &&
      e.version === doc.version &&
      e.index === index,
  );
  if (duplicate) return duplicate.id;
  requireThat(r.evidence.length < 32, "This room supports 32 passages.");
  const id = "e" + (r.evidence.length + 1);
  r.evidence.push({
    id,
    kind: doc.kind,
    ref: doc.id,
    version: doc.version,
    index,
    passage,
    label,
    origin,
    author: doc.author,
    by: actor,
    at: stamp(),
  });
  return id;
}
export function service(port, store) {
  async function resources(room, selectedIds) {
    const documents = new Map(),
      status = {},
      visible = new Set(),
      evidence = [];
    const selected = selectedIds
      ? room.evidence.filter((e) => selectedIds.has(e.id))
      : room.evidence;
    const refs = [
      ...new Map(selected.map((e) => [e.kind + e.ref, e])).values(),
    ];
    for (let i = 0; i < refs.length; i += 3) {
      await Promise.all(
        refs.slice(i, i + 3).map(async (e) => {
          let doc = null;
          try {
            doc = await port.source({ kind: e.kind, id: e.ref });
          } catch (err) {
            if (isConsent(err) || err.status === 429 || err.status >= 500)
              throw err;
          }
          documents.set(e.kind + e.ref, doc);
        }),
      );
    }
    for (const e of selected) {
      const d = documents.get(e.kind + e.ref);
      status[e.id] = d
        ? d.version === e.version && d.passages[e.index] === e.passage
          ? "Current"
          : "Changed"
        : "Unavailable";
      if (d) {
        visible.add(e.id);
        evidence.push({
          ...e,
          title: d.title,
          path: d.path,
          liveVersion: d.version,
          status: status[e.id],
        });
      } else
        evidence.push({
          id: e.id,
          status: "Unavailable",
          label: "Restricted or unavailable source",
        });
    }
    return { status, visible, evidence };
  }
  async function view(r, actor) {
    member(r, actor);
    const { status, visible, evidence } = await resources(r);
    const rounds = r.rounds.map((x) =>
        projectRound(
          {
            ...x,
            blockedAtReveal: (
              x.evidenceIds ||
              r.evidence.filter((e) => e.at <= x.at).map((e) => e.id)
            ).every((id) => visible.has(id))
              ? x.blockedAtReveal
              : null,
            evidenceIds:
              x.evidenceIds ||
              r.evidence.filter((e) => e.at <= x.at).map((e) => e.id),
          },
          actor,
          visible,
        ),
      ),
      round = rounds.at(-1);
    // A version can appear in several rounds. Reuse checks within this caller's view only.
    const evaluations = new Map();
    function checkedVersion(id, version) {
      if (!evaluations.has(version))
        evaluations.set(
          version,
          evaluateVersion(id, version, r.criteria, status),
        );
      return evaluations.get(version);
    }
    let previous;
    for (const past of rounds.filter((x) => x.revealed)) {
      const checked = past.versions.map(({ id, number }) =>
        checkedVersion(
          id,
          getById(r.alternatives, id).versions.find((v) => v.number === number),
        ),
      );
      if (previous) {
        past.changes = [];
        for (const after of checked) {
          const before = previous.checked.find((a) => a.id === after.id);
          if (!before || before.version === after.version) continue;
          const measures = after.cells.flatMap((cell, i) => {
            const prior = before.cells[i];
            if (
              cell.actual == null ||
              prior.actual == null ||
              prior.actual === cell.actual
            )
              return [];
            return [
              {
                criterion: cell.criterion,
                before: prior.actual,
                after: cell.actual,
                unit: cell.unit,
                limit: cell.limit,
              },
            ];
          });
          past.changes.push({
            id: after.id,
            name: after.name,
            fromRound: previous.number,
            fromVersion: before.version,
            toVersion: after.version,
            fromOutcome: before.feasibility,
            toOutcome: after.feasibility,
            measures,
          });
        }
      }
      previous = { number: past.number, checked };
      const visibleReviews = past.reviews.filter((v) => !v.restricted);
      if (visibleReviews.length !== past.reviews.length) continue;
      if (past.evidenceIds.every((id) => status[id] === "Current"))
        past.blockedRechecked = checked.filter(
          (a) => a.feasibility === "Blocked",
        ).length;
      for (const alternative of checked) {
        for (const cell of alternative.cells.filter(
          (c) => c.state === "Violated",
        )) {
          const criterion = getById(r.criteria, cell.criterion);
          const bound = criterion.bounds.find(
            (b) =>
              past.evidenceIds.includes(b.evidence) &&
              visibleReviews.filter((v) => v.considered.includes(b.evidence))
                .length === 1,
          );
          if (!bound) continue;
          past.focus = {
            evidence: bound.evidence,
            actor: visibleReviews.find((v) =>
              v.considered.includes(bound.evidence),
            ).actor,
            alternative: alternative.name,
            criterion: criterion.name,
            value: cell.actual,
            limit: cell.limit,
            unit: cell.unit,
            operator: criterion.operator,
          };
          break;
        }
        if (past.focus) break;
      }
    }
    const mask = (p) =>
      visible.has(p.evidence) ? p : { evidence: p.evidence, restricted: true };
    const alternatives = r.alternatives.map((a) => ({
      ...a,
      versions: a.versions.map((v) => ({
        ...v,
        claims: v.claims.map((c) => ({
          ...c,
          reason: c.parts.every((p) => visible.has(p.evidence)) ? c.reason : "",
          parts: c.parts.map(mask),
        })),
      })),
    }));
    const concerns = r.concerns.map((c) =>
      c.evidence && !visible.has(c.evidence)
        ? { id: c.id, title: "Restricted concern", status: "Restricted" }
        : { ...c },
    );
    const receipts = {};
    for (const c of concerns) {
      if (c.issue) {
        try {
          const d = await port.source({ kind: "jira", id: c.issue });
          receipts[c.id] = d.path;
        } catch (e) {
          if (isConsent(e)) throw e;
        }
        delete c.issue;
      }
    }
    let pagePath = "",
      pageVersion = null;
    if (r.record?.page) {
      try {
        const page = await port.source({ kind: "wiki", id: r.record.page });
        pagePath = page.path;
        pageVersion = page.version;
      } catch (e) {
        if (isConsent(e)) throw e;
      }
    }
    const { page: ignored, ...record } = r.record || {};
    return {
      question: r.question,
      objective: r.objective,
      deadline: r.deadline,
      phase: r.phase,
      driver: r.driver,
      approver: r.approver,
      people: r.people,
      actor,
      example: r.example || "",
      needsLinkRepair: !!r.anchor && !r.siteLinksVerified,
      setup: r.setup
        ? { remaining: r.setup.steps.length - r.setup.index }
        : null,
      evidence,
      criteria: r.criteria.map((c) => ({
        id: c.id,
        name: c.name,
        scope: c.scope,
        period: c.period,
        type: c.type,
        operator: c.operator,
        strength: c.strength,
        bounds: c.bounds.map(mask),
      })),
      alternatives,
      rounds,
      round,
      evaluation: r.alternatives.map((a) => checkedVersion(a.id, latest(a))),
      coverage: round?.revealed
        ? coverage(
            evidence.filter(
              (e) => visible.has(e.id) && round.evidenceIds.includes(e.id),
            ),
            round.reviews.filter((x) => !x.restricted),
          )
        : [],
      concerns,
      receipts,
      record: r.record ? { ...record, pagePath, pageVersion } : null,
    };
  }
  async function dispatch(action, d, ctx, retry = 0) {
    requireThat(
      ctx.account && ctx.project && ctx.cloud,
      "Open Blindspot in a signed-in Jira project.",
    );
    await store.meter("requests", 1200);
    const actor = ctx.account,
      pid = integerId.parse(String(ctx.project)),
      project = await port.project(pid);
    requireThat(String(project.id) === pid, "Cannot access the project.");
    const dir = "directory-" + pid;
    if (action === "list") {
      const row = await store.load(dir);
      return {
        rooms: (row?.data.items || [])
          .filter((x) => x.members.includes(actor))
          .map(({ number, question }) => ({ number, question })),
        project: project.key,
      };
    }
    if (action === "people") return port.people(d.query);
    if (action === "options") {
      const [spaces, types] = await Promise.allSettled([
        port.spaces(),
        port.types(pid),
      ]);
      for (const v of [spaces, types])
        if (v.status === "rejected" && isConsent(v.reason)) throw v.reason;
      return {
        spaces: spaces.value || [],
        types: types.value || [],
        notice: [spaces, types]
          .filter((x) => x.status === "rejected")
          .map((x) => x.reason.message)
          .join(" "),
      };
    }
    if (action === "create") {
      const row = await store.load(dir),
        items = row?.data.items || [],
        nonce = z.uuid().parse(d.request);
      const existing = items.find(
        (x) => x.nonce === nonce && x.members.includes(actor),
      );
      if (existing) return { number: existing.number };
      requireThat(items.length < 24, "This project has reached 24 rooms.");
      const sample = d.example
        ? examples[z.enum(["launch", "archive"]).parse(d.example)]
        : null;
      const user = await port.me();
      requireThat(user.accountId === actor, "Identity could not be verified.");
      const participants = sample
        ? sample.roles.map((name, i) => ({
            id: "sample-" + i,
            name: name + " (example)",
            role: "Contributor",
          }))
        : z
            .array(
              z.object({
                id: key,
                role: z.enum(["Contributor", "Approver", "Informed"]),
              }),
            )
            .max(11)
            .default([])
            .parse(d.participants);
      if (!sample)
        for (const p of participants || []) {
          requireThat(
            !p.id.startsWith("sample-"),
            "Reserved participant identity.",
          );
          const user = await port.user(p.id);
          requireThat(
            user.active && user.accountType === "atlassian",
            "Choose active Atlassian users.",
          );
          p.name = user.displayName;
        }
      const room = makeRoom(
        {
          ...d,
          ...(sample
            ? {
                question: sample.question,
                objective: sample.objective,
                alternatives: sample.alternatives,
                approver: actor,
              }
            : {}),
          participants,
          driverName: user.displayName,
        },
        actor,
        stamp(),
      );
      if (sample) {
        integerId.parse(d.space);
        integerId.parse(d.issueType);
        room.example = d.example;
        room.setup = {
          space: d.space,
          type: d.issueType,
          index: 0,
          marker: "bs-" + randomUUID().slice(0, 12),
          steps: [
            "issue",
            ...sample.docs.map((_, i) => "page" + i),
            ...sample.docs.map((_, i) => "link" + i),
            "prepare",
          ],
          pages: [],
        };
      }
      const number = items.length + 1;
      await store.commit([
        [
          dir,
          row?.revision || 0,
          {
            items: [
              ...items,
              {
                number,
                nonce,
                question: room.question,
                members: room.people.map((p) => p.id),
              },
            ],
          },
        ],
        [rid(pid, number), 0, room],
      ]);
      return { number };
    }
    const number = shortId.parse(d.number),
      roomKey = rid(pid, number),
      row = await store.load(roomKey);
    requireThat(row, "This decision room is unavailable.");
    const r = row.data;
    member(r, actor);
    if (action === "get")
      return {
        ...(await view(r, actor)),
        revision: row.revision,
        number,
        project: project.key,
      };
    if (action === "inspect") return port.source(refSchema.parse(d.ref));
    if (action === "inspectEvidence") {
      const target = getById(r.evidence, key.parse(d.id));
      const ids = new Set(
        r.evidence
          .filter(
            (e) =>
              e.kind === target.kind &&
              e.ref === target.ref &&
              e.version === target.version,
          )
          .map((e) => e.id),
      );
      const { evidence } = await resources(r, ids);
      const selected = getById(evidence, target.id);
      return {
        selected,
        related:
          selected.status === "Unavailable"
            ? []
            : evidence.filter((e) => e.id !== target.id),
      };
    }
    const receiptKey = (token) =>
      "discovery-" + hash([actor, roomKey, z.uuid().parse(token)].join("|"));
    async function withOrigin(result) {
      const token = randomUUID();
      await store.cacheWrite(receiptKey(token), {
        refs: result.items.map((item) => item.kind + ":" + item.id),
        origin: result.origin,
      });
      return { ...result, receipt: token };
    }
    if (action === "pages")
      return withOrigin(await port.pages(integerId.parse(d.space)));
    if (action === "linked") {
      const parent = refSchema.parse({ kind: "jira", id: d.id });
      const result = await port.linked(parent.id, await port.siteOrigin());
      const receipt = d.receipt
        ? await store.cacheRead(receiptKey(d.receipt))
        : null;
      if (
        receipt?.origin === "Teamwork Graph" &&
        receipt.refs.includes("jira:" + parent.id)
      )
        result.origin = "Teamwork Graph project member → Jira REST links";
      return withOrigin(result);
    }
    if (action === "discover") {
      const cursor = z.string().max(1500).default("").parse(d.cursor),
        mode = z.enum(["graph", "rest"]).parse(d.mode);
      let result;
      // Cache only provenance receipts. Displayed candidate titles always come from a fresh user-authorized read.
      if (mode === "graph") {
        try {
          await store.meter("graph", 36);
        } catch (error) {
          if (error.code !== "GRAPH_LIMIT") throw error;
          return withOrigin({
            ...(await port.search(pid)),
            why: "This installation has used its monthly Graph allowance. Showing recent work from Jira.",
          });
        }
        result = await port.discover(pid, ctx.cloud, cursor);
      } else result = await port.search(pid, cursor);
      return withOrigin(result);
    }
    writer(r, actor);
    const nonce = z.uuid().parse(d.request);
    const seedProgress = (revision) => ({
      saved: true,
      revision,
      remaining: r.setup ? r.setup.steps.length - r.setup.index : 0,
    });
    if (r.operations.some((o) => o.nonce === nonce && o.actor === actor))
      return action === "seed" ? seedProgress(row.revision) : { saved: true };
    requireThat(
      d.revision === row.revision ||
        (action === "assessment" &&
          r.phase === "Independent review" &&
          d.round === roundOf(r).number &&
          !roundOf(r).reviews.some((v) => v.actor === actor)),
      "This room changed. Refresh and retry your edit.",
    );
    const save = async () => {
      r.operations = [...r.operations.slice(-35), { actor, nonce }];
      try {
        await store.commit([[roomKey, row.revision, r]]);
      } catch (error) {
        if (
          action === "assessment" &&
          retry < 2 &&
          error.code === "REVISION_CONFLICT"
        )
          return dispatch(action, d, ctx, retry + 1);
        throw error;
      }
      return { saved: true };
    };
    if (action === "seed") {
      driver(r, actor);
      requireThat(r.setup, "The example has already been prepared.");
      await seedStep(r, actor, roomKey, pid);
      await save();
      return seedProgress(row.revision + 1);
    }
    requireThat(!r.setup, "Finish creating the example records first.");
    if (action === "evidence") {
      editable(r);
      const doc = await port.source(refSchema.parse(d.ref));
      requireThat(
        doc.version === d.version,
        "The source changed. Inspect it again.",
      );
      let origin = "Manually selected source";
      if (d.receipt) {
        const receipt = z.uuid().safeParse(d.receipt).success
          ? await store.cacheRead(receiptKey(d.receipt))
          : null;
        if (receipt?.refs.includes(doc.kind + ":" + doc.id))
          origin = receipt.origin;
      }
      addEvidence(
        r,
        actor,
        doc,
        z.number().int().min(0).max(79).parse(d.index),
        text.parse(d.label),
        origin,
      );
      changed(r);
    } else if (
      action === "criterion" ||
      action === "bound" ||
      action === "revise"
    ) {
      const measures =
        action === "criterion"
          ? d.bounds
          : action === "bound"
            ? [d.bound]
            : d.claims?.flatMap((c) => c.parts);
      requireThat(
        Array.isArray(measures),
        "Choose the measurements to confirm.",
      );
      const { status } = await resources(
        r,
        new Set(measures.map((p) => p.evidence)),
      );
      requireThat(
        measures.every((p) => status[p.evidence] === "Current"),
        "Select current accessible evidence.",
      );
      if (action === "criterion") addCriterion(r, actor, d);
      else if (action === "bound") addBound(r, actor, d);
      else revise(r, actor, d, stamp());
    } else if (action === "start") start(r, actor, stamp());
    else if (action === "assessment") {
      const considered = z.array(key).max(32).parse(d.considered);
      const { visible } = await resources(r, new Set(considered));
      requireThat(
        considered.every((id) => visible.has(id)),
        "Select visible evidence.",
      );
      assess(r, actor, d, stamp());
    } else if (action === "reveal") {
      reveal(r, actor, d.incomplete, stamp());
      const s = roundOf(r);
      s.blockedAtReveal = compare(r, (await resources(r)).status).filter(
        (x) => x.feasibility === "Blocked",
      ).length;
    } else if (action === "concern") {
      requireThat(!r.record, "This decision is approved.");
      const titleValue = text.parse(d.title);
      requireThat(r.concerns.length < 16, "This room supports 16 concerns.");
      r.concerns.push({
        id: "q" + (r.concerns.length + 1),
        title: titleValue,
        status: "Open",
        by: actor,
      });
    } else if (action === "close") {
      driver(r, actor);
      requireThat(!r.record, "This decision is approved.");
      const c = getById(r.concerns, d.id);
      const { status } = await resources(r, new Set([d.evidence]));
      requireThat(status[d.evidence] === "Current", "Select a current source.");
      Object.assign(c, {
        status: "Reviewed",
        resolution: text.parse(d.resolution),
        evidence: d.evidence,
        reviewer: actor,
      });
    } else if (action === "work") {
      const c = getById(r.concerns, d.id);
      requireThat(
        c.status === "Open" && !r.record && d.confirm === true,
        "Confirm an open concern before creating work.",
      );
      if (!c.issue) {
        const related = d.related
          ? refSchema.parse({ kind: "jira", id: d.related }).id
          : r.anchor;
        const type = integerId.parse(d.issueType),
          marker = "bs-" + hash(roomKey + ":" + c.id + ":" + ctx.cloud);
        const fields = {
          project: { id: pid },
          issuetype: { id: type },
          summary: text.parse(d.title),
          labels: [marker],
        };
        if (related) await port.source({ kind: "jira", id: related });
        await port.checkFields(pid, type, Object.keys(fields));
        const issue = await external(
          roomKey + "-work-" + c.id,
          () => port.findIssue(pid, marker),
          () => port.createIssue(fields),
          hash(JSON.stringify(fields) + String(related || "")),
        );
        if (related)
          await port.linkWork(issue.id, related, await port.siteOrigin());
        c.issue = String(issue.id);
        if (related) c.related = related;
      }
    } else if (action === "approve") {
      approve(r, actor, d, (await resources(r)).status, stamp());
    } else if (action === "publish") {
      requireThat(
        r.approver === actor && r.record && d.confirm === true,
        "Only the approver can publish the reviewed text.",
      );
      const titleValue = text.parse(d.title),
        summary = z.string().trim().min(12).max(8000).parse(d.summary),
        space = integerId.parse(d.space);
      const identity = hash(roomKey + ctx.cloud);
      const titleOut = titleValue + " [BS-" + identity.slice(0, 7) + "]";
      const page = await external(
        roomKey + "-record",
        () => port.findPage(space, titleOut),
        () =>
          port.createPage(
            space,
            titleOut,
            summary
              .split("\n")
              .filter(Boolean)
              .map((s) => "<p>" + port.escape(s) + "</p>")
              .join(""),
          ),
        hash(space + titleOut + summary),
      );
      r.record.page = String(page.id);
      r.record.publishedAt = stamp();
      r.phase = "Published";
    } else if (action === "addendum") {
      requireThat(
        r.phase === "Published" && r.approver === actor && d.confirm === true,
        "Only the approver can publish an approved addendum.",
      );
      const message = note.parse(d.message);
      requireThat(message.length >= 8, "Enter the approved addendum.");
      const rev = z.coerce.number().int().min(1).parse(d.pageVersion);
      await port.appendRecord(r.record.page, rev, message, nonce);
      r.record.addenda = [
        ...(r.record.addenda || []),
        { at: stamp(), version: rev + 1, by: actor },
      ];
    } else if (action === "repairLinks") {
      driver(r, actor);
      requireThat(
        r.anchor && r.example && !r.siteLinksVerified,
        "The example links are already current.",
      );
      const sourceIds = new Set((r.sampleEvidence || []).flat());
      const pages = new Set(
        r.evidence
          .filter((e) => sourceIds.has(e.id) && e.kind === "wiki")
          .map((e) => e.ref),
      );
      if (r.revisionPage) pages.add(r.revisionPage);
      const origin = await port.siteOrigin();
      for (const id of pages) await port.linkPage(r.anchor, id, origin);
      for (const c of r.concerns.filter((c) => c.issue))
        await port.linkWork(c.issue, c.related || r.anchor, origin);
      r.siteLinksVerified = true;
    } else if (action === "sampleRevision") {
      driver(r, actor);
      requireThat(
        r.example === "launch" && r.phase === "Revealed",
        "Reveal the launch example first.",
      );
      await revisionExample(r, actor);
    } else throw Error("Unknown room action.");
    return save();
  }
  async function external(k, find, create, signature = "") {
    const row = await store.load(k);
    if (row) {
      requireThat(
        row.data.state === "rejected" || row.data.signature === signature,
        "Resume with the original request details.",
      );
      if (row.data.id) return { id: row.data.id };
    }
    if (row && row.data.state === "pending") {
      const found = await find();
      requireThat(
        found?.id,
        "The previous write is unconfirmed. Refresh and retry reconciliation after indexing. No duplicate was sent.",
      );
      await store.commit([
        [k, row.revision, { id: String(found.id), signature }],
      ]);
      return found;
    }
    const rev = row?.revision || 0;
    await store.commit([[k, rev, { state: "pending", signature }]]);
    let result;
    try {
      result = await create();
    } catch (e) {
      if ([400, 401, 403, 404, 422, 429].includes(e.status))
        await store.commit([[k, rev + 1, { state: "rejected", signature }]]);
      throw e;
    }
    await store.commit([[k, rev + 1, { id: String(result.id), signature }]]);
    return result;
  }
  async function seedStep(r, actor, roomKey, pid) {
    const s = r.setup,
      example = examples[r.example],
      step = s.steps[s.index],
      storageKey = roomKey + "-" + step;
    if (step === "issue") {
      const fields = {
        project: { id: pid },
        issuetype: { id: s.type },
        summary: "Blindspot example · " + r.question,
        description: port.adf(
          "Fictional decision exercise. Linked Confluence pages contain the source evidence.",
        ),
        labels: [s.marker],
      };
      await port.checkFields(pid, s.type, Object.keys(fields));
      s.issue = String(
        (
          await external(
            storageKey,
            () => port.findIssue(pid, s.marker),
            () => port.createIssue(fields),
          )
        ).id,
      );
    } else if (step.startsWith("page")) {
      const doc = example.docs[Number(step.slice(4))],
        title = "Blindspot example · " + doc.name + " · " + s.marker;
      const html =
        "<p>Fictional organizational evidence for a Blindspot walkthrough.</p>" +
        doc.lines.map((line) => "<p>" + port.escape(line) + "</p>").join("");
      s.pages.push(
        String(
          (
            await external(
              storageKey,
              () => port.findPage(s.space, title),
              () => port.createPage(s.space, title, html),
            )
          ).id,
        ),
      );
    } else if (step.startsWith("link")) {
      s.origin ||= await port.siteOrigin();
      await port.linkPage(s.issue, s.pages[Number(step.slice(4))], s.origin);
    } else {
      const ids = [];
      for (const [i, page] of s.pages.entries()) {
        if (r.example === "launch" && i === 4) {
          r.revisionPage = page;
          continue;
        }
        const doc = await port.source({ kind: "wiki", id: page });
        ids[i] = example.docs[i].lines.map((line, j) => {
          const index = doc.passages.indexOf(line);
          requireThat(
            index >= 0,
            "The fictional source changed before setup finished.",
          );
          return addEvidence(
            r,
            actor,
            doc,
            index,
            example.docs[i].name + " · " + (j + 1),
            "Fictional example · retrieved Confluence page",
          );
        });
      }
      const sampleData = (v, unit, evidence, label = "") => ({
        value: v,
        unit,
        evidence,
        label,
      });
      example.criteria.forEach(
        ([name, scope, period, type, operator, unit, v, i, j]) =>
          addCriterion(r, actor, {
            name,
            scope,
            period,
            type,
            operator,
            strength: "Hard",
            bounds: [sampleData(v, unit, ids[i][j])],
          }),
      );
      const srcIndex = r.example === "launch" ? 3 : 1;
      r.alternatives.forEach((a, i) =>
        revise(
          r,
          actor,
          {
            id: a.id,
            name: latest(a).name,
            change: "Confirm initial plan against source",
            claims: example.values[i].map((v, j) => ({
              criterion: r.criteria[j].id,
              mode: "value",
              parts: [sampleData(v, example.criteria[j][5], ids[srcIndex][i])],
            })),
          },
          stamp(),
        ),
      );
      r.sampleEvidence = ids;
      r.anchor = s.issue;
      r.siteLinksVerified = true;
      start(r, actor, stamp());
      example.roles.forEach((_, i) =>
        assess(
          r,
          "sample-" + i,
          {
            round: 1,
            preference: r.alternatives[example.preferences[i]].id,
            considered: example.considered[i].map((j) => r.evidence[j].id),
            reason: example.reasons[i],
            submitted: true,
          },
          stamp(),
        ),
      );
      delete r.setup;
      return;
    }
    s.index++;
  }
  async function revisionExample(r, actor) {
    const { status } = await resources(r);
    requireThat(
      r.evidence.every((e) => status[e.id] === "Current"),
      "Review changed sources before applying the example revision.",
    );
    const doc = await port.source({ kind: "wiki", id: r.revisionPage });
    const e = examples.launch.docs[4].lines.map((s, i) =>
      addEvidence(
        r,
        actor,
        doc,
        doc.passages.indexOf(s),
        "Finance revision · " + (i + 1),
        "Fictional example · retrieved Confluence page",
      ),
    );
    const plan = examples.launch.revision,
      a = r.alternatives[plan.index];
    const claims = latest(a).claims.map((c, i) =>
      i === 0
        ? {
            criterion: c.criterion,
            mode: "sum",
            reason: "Finance confirmed the revised expense components.",
            parts: plan.cost.map(([label, value]) => ({
              label,
              value,
              unit: "USD",
              evidence: e[1],
            })),
          }
        : {
            ...c,
            parts: [
              { ...c.parts[0], value: plan.other[i - 1], evidence: e[1] },
            ],
          },
    );
    revise(
      r,
      actor,
      { id: a.id, name: plan.name, change: plan.change, claims },
      stamp(),
    );
  }
  return { dispatch };
}
