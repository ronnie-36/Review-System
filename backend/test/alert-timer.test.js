// The Cloudflare Worker in deploy/alert-timer starts the alert workflows on time.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import worker, { WORKFLOWS, dispatch } from "../../deploy/alert-timer/worker.js";

const root = fileURLToPath(new URL("../../", import.meta.url));
const env = { GITHUB_REPO: "owner/repo", GITHUB_REF: "main", GITHUB_TOKEN: "test-token" };

test("every cron in wrangler.toml starts an existing workflow that allows manual runs", () => {
  const toml = readFileSync(`${root}deploy/alert-timer/wrangler.toml`, "utf8");
  const crons = JSON.parse(toml.match(/^crons\s*=\s*(\[.*\])/m)[1]);
  assert.deepEqual(crons.sort(), Object.keys(WORKFLOWS).sort());
  for (const file of Object.values(WORKFLOWS)) {
    const path = `${root}.github/workflows/${file}`;
    assert.ok(existsSync(path), file);
    assert.match(readFileSync(path, "utf8"), /^\s*workflow_dispatch:/m, `${file} needs workflow_dispatch`);
  }
});

test("dispatch calls GitHub's workflow_dispatch API with the token and branch", async () => {
  let call;
  await dispatch("uptime.yml", env, async (url, init) => { call = { url, init }; return new Response(null, { status: 204 }); });
  assert.equal(call.url, "https://api.github.com/repos/owner/repo/actions/workflows/uptime.yml/dispatches");
  assert.equal(call.init.method, "POST");
  assert.equal(call.init.headers.Authorization, "Bearer test-token");
  assert.deepEqual(JSON.parse(call.init.body), { ref: "main" });
});

test("a refused dispatch throws, so the Worker's logs show the failure", async () => {
  await assert.rejects(
    dispatch("uptime.yml", env, async () => new Response("Bad credentials", { status: 401 })),
    /uptime\.yml failed: HTTP 401 Bad credentials/,
  );
});

test("an unknown cron or a missing token fails loudly", async () => {
  await assert.rejects(worker.scheduled({ cron: "* * * * *" }, env), /No workflow/);
  await assert.rejects(worker.scheduled({ cron: "30 3 * * *" }, { ...env, GITHUB_TOKEN: "" }), /GITHUB_TOKEN/);
});
