export async function discoverProject(pid, cloud, cursor, query, fallback) {
  const prefix = "ari:cloud:jira:" + cloud + ":";
  try {
    const response = await query(prefix + "project/" + pid, cursor || null);
    const page = response.data?.jiraSpaceWorkItems;
    if (!response.errors?.length && page?.edges?.length) {
      const items = page.edges
        .map((e) => e?.node)
        .filter(
          (n) =>
            n?.id?.startsWith(prefix + "issue/") &&
            /^\d+$/.test(n.id.split("/").pop()) &&
            n.key &&
            typeof n.summary === "string",
        )
        .map((n) => ({
          kind: "jira",
          id: n.id.split("/").pop(),
          title: n.key + " · " + n.summary,
        }));
      if (items.length)
        return {
          origin: "Teamwork Graph",
          why: "Project membership returned by jiraSpaceWorkItems",
          items,
          cursor: page.pageInfo?.hasNextPage ? page.pageInfo.endCursor : "",
        };
    }
  } catch (e) {
    if (/NEEDS_AUTHENTICATION/.test(String(e.code) + e.message)) throw e;
  }
  return {
    ...(await fallback(pid)),
    why: "Graph returned no usable edges or was unavailable. Showing recent work from Jira.",
  };
}
