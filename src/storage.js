import { kvs, Filter, FilterConditions } from "@forge/kvs";
export const load = (key) => kvs.entity("room").get(key);
export async function commit(entries) {
  let tx = kvs.transact();
  for (const [key, revision, data] of entries) {
    if (Buffer.byteLength(JSON.stringify(data)) > 94000)
      throw Error("This room has reached its storage limit. Start a new room.");
    const condition = new Filter().and(
      "revision",
      revision
        ? FilterConditions.equalTo(revision)
        : FilterConditions.notExists(),
    );
    tx = tx.set(
      key,
      { revision: revision + 1, data },
      { entityName: "room", conditions: condition },
    );
  }
  try {
    await tx.execute();
  } catch (e) {
    if (/condition|transaction.*cancel/i.test(String(e.code) + " " + e.message))
      throw Object.assign(
        Error("Another change arrived. Refresh the room before retrying."),
        { code: "REVISION_CONFLICT" },
      );
    throw e;
  }
}
export async function meter(kind, limit) {
  if (process.env.BLINDSPOT_PAUSED === "1")
    throw Error("The operator has paused Blindspot.");
  const k = ["usage", kind, new Date().toISOString().slice(0, 7)].join("-");
  for (let attempt = 0; attempt < 3; attempt++) {
    const row = await load(k),
      n = row?.revision || 0;
    if (n >= limit)
      throw Object.assign(
        Error(
          "The monthly " +
            kind +
            " allowance for this installation is exhausted.",
        ),
        { code: kind === "graph" ? "GRAPH_LIMIT" : "REQUEST_LIMIT" },
      );
    try {
      await commit([[k, n, { count: n + 1 }]]);
      return;
    } catch (e) {
      if (e.code !== "REVISION_CONFLICT" || attempt === 2) throw e;
    }
  }
}
export const cacheRead = (k) => kvs.get(k);
export const cacheWrite = (k, v) =>
  kvs.set(k, v, { ttl: { value: 10, unit: "MINUTES" } });
