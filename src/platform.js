import { discoverProject } from "./discovery.js";
import * as api from "@forge/api";
import { route } from "@forge/api";
import { refSchema, requireThat } from "./domain.js";
import { createHash } from "node:crypto";
const headers = {
  Accept: "application/json",
  "Content-Type": "application/json",
};
export class ProductError extends Error {
  constructor(product, status) {
    super(
      status === 429
        ? product + " is rate limited. Wait before retrying."
        : product +
            " returned " +
            status +
            ". Check the source, permissions and connected products.",
    );
    this.status = status;
  }
}
async function json(response, product) {
  const r = await response;
  if (!r.ok) throw new ProductError(product, r.status);
  return r.status === 204 ? {} : r.json();
}
const opts = (method, body) => ({
  method,
  headers,
  ...(body ? { body: JSON.stringify(body) } : {}),
});
const jira = (path, method = "GET", body) =>
  json(api.asUser().requestJira(path, opts(method, body)), "Jira");
const wiki = (path, method = "GET", body) =>
  json(api.asUser().requestConfluence(path, opts(method, body)), "Confluence");
export const me = () => jira(route`/rest/api/3/myself`);
export const project = (id) => jira(route`/rest/api/3/project/${id}`);
export async function people(q) {
  requireThat(
    typeof q === "string" && q.trim().length >= 2 && q.length <= 80,
    "Enter at least two characters.",
  );
  const list = await jira(
    route`/rest/api/3/user/search?query=${q}&maxResults=8`,
  );
  return list
    .filter((p) => p.active && p.accountType === "atlassian")
    .map((p) => ({ id: p.accountId, name: p.displayName }));
}
export async function spaces() {
  const r = await wiki(route`/wiki/api/v2/spaces?status=current&limit=50`);
  return r.results.map((s) => ({ id: s.id, name: s.name }));
}
export async function types(id) {
  const r = await jira(
    route`/rest/api/3/issue/createmeta/${id}/issuetypes?maxResults=70`,
  );
  return (r.issueTypes || r.values || []).map((t) => ({
    id: t.id,
    name: t.name,
    subtask: t.subtask,
  }));
}
export const digest = (s) =>
  createHash("sha256").update(s).digest("hex").slice(0, 32);
export function passages(doc) {
  const out = [];
  function inline(n) {
    if (n?.type === "hardBreak") return " ";
    if (n?.text) return n.text;
    return (n?.content || []).map(inline).join("");
  }
  function walk(n) {
    if (["paragraph", "heading"].includes(n?.type)) {
      let s = inline(n).trim();
      if (s && s.length <= 1800 && out.length < 80) out.push(s);
    } else for (const child of n?.content || []) walk(child);
  }
  walk(doc);
  return out;
}
export async function source(ref) {
  const { kind, id } = refSchema.parse(ref);
  if (kind === "jira") {
    const r = await jira(
      route`/rest/api/3/issue/${id}?fields=summary,description,updated,creator,project`,
    );
    return {
      kind,
      id: r.id,
      title: r.fields.summary,
      version: r.fields.updated,
      author: r.fields.creator?.displayName || "",
      path: "/browse/" + r.key,
      passages: passages(r.fields.description),
    };
  }
  requireThat(/^\d+$/.test(id), "Use a numeric Confluence page ID.");
  const r = await wiki(
    route`/wiki/api/v2/pages/${id}?body-format=atlas_doc_format`,
  );
  requireThat(
    r.status === "current",
    "Only published, current pages are supported.",
  );
  const raw = r.body?.atlas_doc_format?.value || "{}";
  requireThat(raw.length <= 250000, "This page exceeds the supported size.");
  return {
    kind,
    id: String(r.id),
    title: r.title,
    version: String(r.version.number),
    author: r.version.authorId || r.authorId || "",
    path: "/wiki/pages/viewpage.action?pageId=" + r.id,
    passages: passages(JSON.parse(raw)),
  };
}
export async function search(pid, cursor) {
  const r = await jira(route`/rest/api/3/search/jql`, "POST", {
    jql: "project = " + Number(pid) + " ORDER BY updated DESC",
    maxResults: 12,
    fields: ["summary"],
    ...(cursor ? { nextPageToken: cursor } : {}),
  });
  return {
    origin: "Jira REST",
    why: "Recent work in this Jira project",
    items: (r.issues || []).map((i) => ({
      kind: "jira",
      id: i.id,
      title: i.key + " · " + i.fields.summary,
    })),
    cursor: r.nextPageToken || "",
  };
}
export function discover(pid, cloud, cursor = "") {
  return discoverProject(
    pid,
    cloud,
    cursor,
    (spaceAri, after) =>
      json(
        api
          .asUser()
          .requestTeamworkGraph(
            "query Blindspot_projectEvidence($spaceAri: ID!, $after: String) { jiraSpaceWorkItems(spaceAri:$spaceAri,first:12,after:$after){edges{node{... on JiraWorkItem{id key summary}}} pageInfo{hasNextPage endCursor}}}",
            { spaceAri, after },
            "Blindspot_projectEvidence",
          ),
        "Teamwork Graph",
      ),
    search,
  );
}
export async function linked(ref, origin) {
  refSchema.parse({ kind: "jira", id: ref });
  const issue = await jira(
    route`/rest/api/3/issue/${ref}?fields=issuelinks,parent`,
  );
  const links = await jira(route`/rest/api/3/issue/${issue.id}/remotelink`);
  const items = [
    issue.fields.parent,
    ...(issue.fields.issuelinks || []).map(
      (l) => l.inwardIssue || l.outwardIssue,
    ),
  ]
    .filter(Boolean)
    .slice(0, 12)
    .map((x) => ({ kind: "jira", id: x.id, title: x.key }));
  for (const l of links.slice(0, 20)) {
    try {
      const u = new URL(l.object.url);
      if (u.origin !== origin) continue;
      const id =
        u.pathname.match(
          /^\/wiki\/(?:spaces\/[^/]+\/pages|pages)\/(\d+)(?:\/|$)/,
        )?.[1] ||
        (u.pathname === "/wiki/pages/viewpage.action"
          ? u.searchParams.get("pageId")
          : null);
      if (id && /^\d+$/.test(id))
        items.push({ kind: "wiki", id, title: "Linked page " + id });
    } catch {}
  }
  return {
    items,
    origin: "Jira REST links",
    why: "Explicit links on this work item",
  };
}
export async function pages(space) {
  const r = await wiki(
    route`/wiki/api/v2/pages?space-id=${space}&status=current&limit=20`,
  );
  return {
    origin: "Confluence REST",
    why: "Published pages in the selected space",
    items: r.results.map((p) => ({ kind: "wiki", id: p.id, title: p.title })),
  };
}
export const escape = (s) =>
  String(s).replace(
    /[&<>"']/g,
    (x) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        x
      ],
  );
export const adf = (s) => ({
  version: 1,
  type: "doc",
  content: s
    .split("\n")
    .filter(Boolean)
    .map((t) => ({ type: "paragraph", content: [{ type: "text", text: t }] })),
});
export async function checkFields(pid, type, fields) {
  const p = await jira(
    route`/rest/api/3/issue/createmeta/${pid}/issuetypes/${type}?maxResults=100`,
  );
  const list = p.fields || p.values || [];
  requireThat(
    p.total <= list.length || p.total == null,
    "Too many configured issue fields.",
  );
  const missing = list.filter(
    (f) =>
      f.required && !f.hasDefaultValue && !fields.includes(f.fieldId || f.key),
  );
  requireThat(
    !missing.length,
    "Select an issue type with defaults for " +
      missing.map((f) => f.name).join(", ") +
      ".",
  );
}
export const createIssue = (fields) =>
  jira(route`/rest/api/3/issue`, "POST", { fields });
export async function findIssue(pid, marker) {
  const r = await jira(route`/rest/api/3/search/jql`, "POST", {
    jql: "project = " + Number(pid) + ' AND labels = "' + marker + '"',
    fields: ["summary"],
    maxResults: 2,
  });
  requireThat(
    r.issues.length < 2,
    "Multiple matching records require manual reconciliation.",
  );
  return r.issues[0] || null;
}
export const createPage = (spaceId, title, html) =>
  wiki(route`/wiki/api/v2/pages`, "POST", {
    spaceId,
    title,
    status: "current",
    body: { representation: "storage", value: html },
  });
export async function findPage(space, title) {
  const r = await wiki(
    route`/wiki/api/v2/pages?space-id=${space}&title=${title}&status=current&limit=2`,
  );
  return r.results.length === 1 ? r.results[0] : null;
}
export async function siteOrigin() {
  const info = await jira(route`/rest/api/3/serverInfo`);
  const u = new URL(info.baseUrl);
  requireThat(
    u.protocol === "https:" && u.hostname !== "api.atlassian.com",
    "Jira did not provide a site URL.",
  );
  return u.origin;
}
export const linkPage = (issue, page, origin) =>
  jira(route`/rest/api/3/issue/${issue}/remotelink`, "POST", {
    globalId: "blindspot-page-" + page,
    object: {
      title: "Decision evidence",
      url: origin + "/wiki/pages/viewpage.action?pageId=" + page,
    },
  });
export const user = (id) => jira(route`/rest/api/3/user?accountId=${id}`);
async function jsonEmpty(response) {
  const r = await response;
  if (!r.ok) throw new ProductError("Jira", r.status);
}
export async function linkWork(issue, related, origin) {
  const sourceIssue = await source({ kind: "jira", id: related });
  const current = await jira(
    route`/rest/api/3/issue/${issue}?fields=issuelinks`,
  );
  const available = await jira(route`/rest/api/3/issueLinkType`);
  const relates = available.issueLinkTypes?.find((t) => t.name === "Relates");
  if (
    relates &&
    !(current.fields.issuelinks || []).some(
      (l) =>
        l.type.id === relates.id &&
        (l.inwardIssue?.id === sourceIssue.id ||
          l.outwardIssue?.id === sourceIssue.id),
    )
  ) {
    await jsonEmpty(
      api
        .asUser()
        .requestJira(
          route`/rest/api/3/issueLink`,
          opts("POST", {
            type: { id: relates.id },
            inwardIssue: { id: String(issue) },
            outwardIssue: { id: sourceIssue.id },
          }),
        ),
    );
  }
  return jira(route`/rest/api/3/issue/${issue}/remotelink`, "POST", {
    globalId: "blindspot-related-" + sourceIssue.id,
    object: {
      title: "Related decision work item",
      url: origin + sourceIssue.path,
    },
  });
}
export async function appendRecord(id, expected, message, nonce) {
  const endpoint = route`/wiki/api/v2/pages/${id}`;
  const page = await wiki(route`/wiki/api/v2/pages/${id}?body-format=storage`),
    marker = "Blindspot addendum " + nonce;
  if (
    page.status === "current" &&
    page.version.number === expected + 1 &&
    page.version.message === marker
  )
    return;
  requireThat(
    page.status === "current" && page.version.number === expected,
    "The published page changed. Refresh and review its current version.",
  );
  const original = page.body?.storage?.value;
  requireThat(
    typeof original === "string" && original.length < 90000,
    "This record exceeds the supported editing size.",
  );
  return wiki(endpoint, "PUT", {
    id,
    status: "current",
    title: page.title,
    body: {
      representation: "storage",
      value:
        original + "<h2>Approved addendum</h2><p>" + escape(message) + "</p>",
    },
    version: { number: expected + 1, message: marker },
  });
}
