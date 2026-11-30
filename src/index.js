import { getAppContext } from "@forge/api";
import { makeResolver } from "@forge/resolver";
import { z } from "zod";
import * as port from "./platform.js";
import * as storage from "./storage.js";
import { service } from "./service.js";
const app = service(port, storage);
async function workspace({ payload, context }) {
  try {
    const ctx = {
      project: context.extension?.project?.id,
      cloud: context.cloudId,
      account: context.accountId,
      origin: context.siteUrl ? new URL(context.siteUrl).origin : "",
    };
    const result = await app.dispatch(payload.action, payload.data || {}, ctx);
    return { result };
  } catch (e) {
    if (/NEEDS_AUTHENTICATION/.test(String(e.code) + e.message)) throw e;
    return {
      error:
        e instanceof z.ZodError
          ? "Check " +
            e.issues
              .map((i) => i.path.join(".") + " (" + i.message + ")")
              .join(", ")
              .slice(0, 300)
          : String(e.message).slice(0, 350),
    };
  }
}
export const handler = makeResolver({ workspace });
export async function brief(payload, context) {
  const projectKey = z
    .string()
    .regex(/^[A-Z][A-Z0-9_]{0,15}$/)
    .parse(payload.projectKey);
  const user = await port.me(),
    project = await port.project(projectKey);
  const url = new URL(project.self);
  const cloud =
    getAppContext().installation?.contexts?.find((c) => c.cloudId)?.cloudId ||
    context?.cloudId;
  if (!cloud || !user.accountId)
    throw Error("A signed-in Atlassian site is required.");
  const r = await app.dispatch(
    "get",
    { number: Number(payload.roomNumber) },
    { project: project.id, cloud, account: user.accountId, origin: url.origin },
  );
  return {
    question: r.question,
    phase: r.phase,
    round: r.round?.number,
    alternatives: r.evaluation.map((a) => ({
      ...a,
      confirmedComponents: r.alternatives
        .find((x) => x.id === a.id)
        .versions.at(-1)
        .claims.filter(
          (c) =>
            c.mode === "sum" &&
            a.cells.find((cell) => cell.criterion === c.criterion)?.actual !==
              undefined,
        )
        .map((c) => ({
          criterion: c.criterion,
          components: c.parts.map((p) => ({
            name: p.label,
            value: p.value,
            unit: p.unit,
            source: r.evidence.find((e) => e.id === p.evidence)?.path,
          })),
        })),
    })),
    coverage: r.coverage.map((c) => ({
      evidence: r.evidence.find((e) => e.id === c.id)?.label,
      references: c.actors.length,
    })),
    coverageScope:
      "References from submitted assessments visible to the caller",
    reviewedChanges: r.round?.revealed ? r.round.changes || [] : [],
    revealed: r.round?.revealed || false,
    missingContributions: r.round?.revealed
      ? r.round.missing.length
      : undefined,
    concerns: r.concerns.map((c) => ({ title: c.title, status: c.status })),
    criteria: r.criteria.map((c) => ({
      id: c.id,
      name: c.name,
      scope: c.scope,
      period: c.period,
    })),
    revisions: r.alternatives.map((a) => ({
      name: a.versions.at(-1).name,
      changes: a.versions.map((v) => v.change),
    })),
  };
}
