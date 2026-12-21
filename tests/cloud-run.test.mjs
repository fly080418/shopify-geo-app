import test from "node:test";
import assert from "node:assert/strict";
import { release } from "../scripts/cloud-run.mjs";

const staging = { TARGET: "staging", GITHUB_REF: "refs/heads/dev", GITHUB_EVENT_NAME: "push",
  OPERATION: "deploy", GCP_PROJECT_ID: "fixture", GCP_REGION: "europe-west1", GITHUB_RUN_ID: "123", GITHUB_RUN_ATTEMPT: "1" };
const prod = { ...staging, TARGET: "production", GITHUB_REF: "refs/heads/main",
  GITHUB_EVENT_NAME: "workflow_dispatch", CONFIRM: "rankpulse-geo", OPERATION: "rollback", REVISION: "rankpulse-geo-old" };

function fixture(env, failAt = 0) {
  const service = env.TARGET === "production" ? "rankpulse-geo" : "rankpulse-geo-staging";
  const before = service + "-live";
  let current = before, candidate, probes = 0;
  const routes = [];
  const run = args => {
    if (args[0] === "revisions") return JSON.stringify({ metadata: { labels: { "serving.knative.dev/service": service } },
      status: { conditions: [{ type: "Ready", status: "True" }] } });
    if (args[1] === "describe") return JSON.stringify({ status: { url: "https://live.run.app", traffic: [
      { revisionName: current, percent: 100 },
      ...(candidate ? [{ tag: "ci-123-1", revisionName: candidate, url: "https://candidate.run.app" }] : []),
    ] } });
    if (args[0] === "deploy") {
      assert.ok(args.includes("--no-traffic"));
      candidate = service + "-ci-123-1";
    } else if (args[3].startsWith("--update-tags=")) candidate = env.REVISION;
    else if (args[3].startsWith("--remove-tags=")) candidate = null;
    else {
      assert.ok(args[3].startsWith("--to-revisions="));
      current = args[3].split("=")[1];
      routes.push(current);
    }
  };
  const probe = async url => {
    probes++;
    assert.equal(url, probes === 1 ? "https://candidate.run.app" : "https://live.run.app");
    if (probes === failAt) throw Error("unhealthy");
  };
  return { routes, before, execute: () => release(env, run, probe, () => {}), tagged: () => !!candidate };
}

test("dev push verifies a zero-traffic revision before promotion", async () => {
  const f = fixture(staging);
  await f.execute();
  assert.deepEqual(f.routes, ["rankpulse-geo-staging-ci-123-1"]);
  assert.equal(f.tagged(), false);
});

test("unhealthy candidate receives no traffic", async () => {
  const f = fixture(staging, 1);
  await assert.rejects(f.execute(), /unhealthy/);
  assert.deepEqual(f.routes, []);
  assert.equal(f.tagged(), false);
});

test("unhealthy live revision restores previous traffic", async () => {
  const f = fixture(staging, 2);
  await assert.rejects(f.execute(), /unhealthy/);
  assert.deepEqual(f.routes, ["rankpulse-geo-staging-ci-123-1", f.before]);
});

test("confirmed rollback probes the requested revision", async () => {
  const f = fixture(prod);
  await f.execute();
  assert.deepEqual(f.routes, [prod.REVISION]);
});

test("production refuses pushes, non-main refs and missing confirmation before cloud access", async () => {
  for (const override of [{ CONFIRM: "" }, { GITHUB_REF: staging.GITHUB_REF }, { GITHUB_EVENT_NAME: "push" }])
    await assert.rejects(release({ ...prod, ...override }, () => assert.fail()), /confirmed manual/);
});

import { waitForDatabase } from "../scripts/wait-db.mjs";
test("retry cold network errors, dispose every client and reject bad credentials", async () => {
  let opens=0, closed=0;
  const factory = code => () => ({
    $queryRawUnsafe: async sql => {
      assert.equal(sql, "SELECT 1");
      if (++opens === 1 || code === "P1000") throw {errorCode:code};
    },
    $disconnect: async () => {closed++;}
  });
  await waitForDatabase(factory("P1001"), async () => {});
  assert.equal(opens,2);
  assert.equal(closed,2);
  await assert.rejects(waitForDatabase(factory("P1000")), /P1000/);
  assert.equal(closed,3);
});

import { verifyProductionNetwork } from "../scripts/cloud-run.mjs";
test("production candidates require the fixed egress network, session pooler and built-in startup", () => {
  const r = {metadata:{annotations:{"run.googleapis.com/vpc-access-egress":"all-traffic",
    "run.googleapis.com/network-interfaces":JSON.stringify([{network:"rankpulse-vpc",subnetwork:"rankpulse-subnet"}])}},
    spec:{containers:[{env:[{name:"DATABASE_URL",value:"postgresql://example.pooler.supabase.com:5432/postgres"}]}]}};
  verifyProductionNetwork(r);
  const c = r.spec.containers[0];
  c.command = ["sh"];
  assert.throws(()=>verifyProductionNetwork(r), /override/);
  c.command = [];
  c.env[0].value = "postgresql://db.example.supabase.co/postgres";
  assert.throws(()=>verifyProductionNetwork(r), /pooler/);
  r.metadata.annotations["run.googleapis.com/vpc-access-egress"]="private-ranges-only";
  assert.throws(()=>verifyProductionNetwork(r), /approved VPC/);
});

test("uncoded cold start retries are bounded and do not expose credentials", async () => {
  let attempts = 0;
  const client = (failures, message) => () => ({
    async $queryRawUnsafe() {
      if (++attempts <= failures) throw new Error(message);
    },
    async $disconnect() {}
  });
  const skip = async () => {};
  await waitForDatabase(client(2, "unavailable"), skip);
  assert.equal(attempts, 3);
  attempts = 0;
  await assert.rejects(waitForDatabase(client(20, "private-host"), skip),
    {message: "Database unavailable (UNCLASSIFIED)"});
  assert.equal(attempts, 12);
  attempts = 0;
  await assert.rejects(waitForDatabase(client(1, "authentication failed: private-host"), skip),
    {message: "Database unavailable (P1000)"});
  assert.equal(attempts, 1);
});
