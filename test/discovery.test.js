import test from "node:test";
import assert from "node:assert/strict";
import { discoverProject } from "../src/discovery.js";
const edge = {
  node: {
    id: "ari:cloud:jira:site:issue/123",
    key: "BDL-1",
    summary: "Source",
  },
};
const fallback = async () => ({ origin: "Jira REST", items: [] });
test("curated graph with pagination and scoped ARIs", async () => {
  const r = await discoverProject(
    "22",
    "site",
    "next",
    async (ari, cursor) => {
      assert.equal(ari, "ari:cloud:jira:site:project/22");
      assert.equal(cursor, "next");
      return {
        data: {
          jiraSpaceWorkItems: {
            edges: [
              null,
              { node: { ...edge.node, id: "ari:cloud:jira:other:issue/123" } },
              edge,
            ],
            pageInfo: { hasNextPage: true, endCursor: "more" },
          },
        },
      };
    },
    fallback,
  );
  assert.equal(r.origin, "Teamwork Graph");
  assert.equal(r.cursor, "more");
  assert.deepEqual(
    r.items.map((x) => x.id),
    ["123"],
  );
});
for (const [name, query] of Object.entries({
  empty: async () => ({ data: {} }),
  partial: async () => ({
    errors: [{ message: "Denied" }],
    data: { jiraSpaceWorkItems: { edges: [edge] } },
  }),
  limited: async () => {
    throw Object.assign(Error("Rate limit"), { status: 429 });
  },
}))
  test("explicit REST fallback for " + name, async () => {
    assert.equal(
      (await discoverProject("22", "site", "", query, fallback)).origin,
      "Jira REST",
    );
  });
test("native consent propagates without fallback", async () => {
  await assert.rejects(
    discoverProject(
      "22",
      "site",
      "",
      async () => {
        throw Object.assign(Error("Authorize"), {
          code: "NEEDS_AUTHENTICATION_ERR",
        });
      },
      fallback,
    ),
    /Authorize/,
  );
});
