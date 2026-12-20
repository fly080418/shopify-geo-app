import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { setTimeout as sleep } from "node:timers/promises";

function gcloud(args) {
  return execFileSync("gcloud", ["run", ...args, "--quiet", "--format=json"], {
    encoding: "utf8", stdio: ["ignore", "pipe", "inherit"], timeout: 1200000,
  });
}

export async function healthy(base) {
  const url = new URL("/health", base);
  if (url.protocol !== "https:" || !url.hostname.endsWith(".run.app")) throw Error("Unexpected service URL");
  for (let i = 0; i < 8; i++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(10000), redirect: "error" });
      const body = res.ok && await res.json();
      if (body.status === "ok" && body.db === "connected" && body.schema === "verified") return;
    } catch { /* A cold revision may still be starting. */ }
    if (i < 7) await sleep(5000);
  }
  throw Error("Cloud Run health check failed");
}

// The production Shopify token is restricted to the existing Cloud NAT egress IP.
export function verifyProductionNetwork(revision) {
  const annotations = revision?.metadata?.annotations ?? {};
  const networks = JSON.parse(annotations["run.googleapis.com/network-interfaces"] || "[]");
  if (annotations["run.googleapis.com/vpc-access-egress"] !== "all-traffic" ||
    networks.length !== 1 || networks[0].network?.split("/").pop() !== "rankpulse-vpc" ||
    networks[0].subnetwork?.split("/").pop() !== "rankpulse-subnet")
    throw Error("Production candidate does not use the approved VPC egress");
  const container = revision.spec?.containers?.[0];
  if (!container || container.command?.length || container.args?.length)
    throw Error("Clear the temporary startup override before promoting this build");
  const database = container.env?.find(v => v.name === "DATABASE_URL");
  if (!database) throw Error("No database configured");
  if (database.value) {
    let valid = false;
    try {
      const u = new URL(database.value);
      valid = u.hostname.endsWith(".pooler.supabase.com") && (u.port || "5432") === "5432";
    } catch { /* Never print the connection string. */ }
    if (!valid) throw Error("Expected the Supabase session pooler for IPv4 egress");
  }
}

export async function release(env, run = gcloud, probe = healthy, report = console.log) {
  const prod = env.TARGET === "production";
  if (!prod && env.TARGET !== "staging") throw Error("Invalid target");
  const service = prod ? "rankpulse-geo" : "rankpulse-geo-staging";
  const rollback = env.OPERATION === "rollback";
  if (prod) {
    if (env.GITHUB_REF !== "refs/heads/main" || env.GITHUB_EVENT_NAME !== "workflow_dispatch" ||
        env.CONFIRM !== service || !["deploy", "rollback"].includes(env.OPERATION))
      throw Error("Production requires a confirmed manual main run");
  } else if (env.GITHUB_REF !== "refs/heads/dev" || env.GITHUB_EVENT_NAME !== "push" || env.OPERATION !== "deploy") {
    throw Error("Staging requires a dev push");
  }
  if (!env.GCP_PROJECT_ID || !env.GCP_REGION || !/^[0-9]+$/.test(env.GITHUB_RUN_ID) ||
      !/^[0-9]+$/.test(env.GITHUB_RUN_ATTEMPT)) throw Error("Missing deployment configuration");
  const invoke = args => run([...args, "--project=" + env.GCP_PROJECT_ID, "--region=" + env.GCP_REGION]);
  const describe = () => JSON.parse(invoke(["services", "describe", service])).status;
  const active = status => {
    const live = status.traffic.filter(t => t.percent > 0);
    if (live.length !== 1 || live[0].percent !== 100 || !live[0].revisionName)
      throw Error("Expected one existing revision serving 100% of traffic");
    return live[0].revisionName;
  };
  const previous = active(describe());
  report("Previous revision: " + previous);
  const suffix = "ci-" + env.GITHUB_RUN_ID + "-" + env.GITHUB_RUN_ATTEMPT;
  const target = rollback ? env.REVISION : service + "-" + suffix;
  if (!target || !target.startsWith(service + "-") || !/^[a-z][a-z0-9-]{0,62}$/.test(target) || target === previous)
    throw Error("Invalid revision");
  const tag = suffix;
  if (rollback) {
    const revision = JSON.parse(invoke(["revisions", "describe", target]));
    if (revision.metadata.labels["serving.knative.dev/service"] !== service ||
        !revision.status.conditions.some(c => c.type === "Ready" && c.status === "True"))
      throw Error("Revision is not ready for this service");
    invoke(["services", "update-traffic", service, "--update-tags=" + tag + "=" + target]);
  } else {
    invoke(["deploy", service, "--source=.", ...(prod ? ["--command=", "--args="] : []), "--no-traffic", "--tag=" + tag, "--revision-suffix=" + suffix]);
  }
  const candidate = describe().traffic.find(t => t.tag === tag && t.revisionName === target);
  if (!candidate?.url) throw Error("Candidate revision URL unavailable");
  report("Candidate revision: " + target);
  const route = revision => invoke(["services", "update-traffic", service, "--to-revisions=" + revision + "=100"]);
  try {
    if (prod && !rollback) verifyProductionNetwork(JSON.parse(invoke(["revisions", "describe", target])));
    await probe(candidate.url);
    if (active(describe()) !== previous) throw Error("Traffic changed during validation");
    try {
      route(target);
      const status = describe();
      if (active(status) !== target) throw Error("Traffic switch not confirmed");
      await probe(status.url);
      report("Verified live revision: " + target);
    } catch (err) {
      if (active(describe()) === target) {
        route(previous);
        const restored = describe();
        if (active(restored) !== previous) throw Error("Rollback not confirmed");
        await probe(restored.url);
        report("Restored previous revision: " + previous);
      }
      throw err;
    }
  } finally {
    if (describe().traffic.some(t => t.tag === tag && t.revisionName === target))
      invoke(["services", "update-traffic", service, "--remove-tags=" + tag]);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await release(process.env, gcloud, healthy, message => {
    console.log(message);
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, message + "\n\n");
  });
}
