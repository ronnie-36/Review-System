// Reliable timer for the alert workflows. GitHub's own `schedule:` runs are best effort and are
// often hours late or skipped, so this Cloudflare Worker (Cron Triggers, free plan) starts them
// on time through the GitHub API. The checks themselves stay in .github/workflows/; a failed run
// emails the owner of GITHUB_TOKEN. See deploy/README.md.

// Cron expression (as in wrangler.toml) -> workflow file to start.
export const WORKFLOWS = {
  "7,37 * * * *": "uptime.yml",
  "30 3 * * *": "wallet.yml",
};

export async function dispatch(workflow, env, fetchImpl = fetch) {
  const url = `https://api.github.com/repos/${env.GITHUB_REPO}/actions/workflows/${workflow}/dispatches`;
  const res = await fetchImpl(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.GITHUB_TOKEN}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "starstone-alert-timer",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ ref: env.GITHUB_REF || "main" }),
  });
  if (res.status !== 204) {
    throw new Error(`Starting ${workflow} failed: HTTP ${res.status} ${(await res.text()).slice(0, 300)}`);
  }
}

export default {
  async scheduled(event, env) {
    const workflow = WORKFLOWS[event.cron];
    if (!workflow) throw new Error(`No workflow for cron "${event.cron}"`);
    if (!env.GITHUB_TOKEN) throw new Error("GITHUB_TOKEN secret is not set (wrangler secret put GITHUB_TOKEN)");
    await dispatch(workflow, env);
    console.log(`Started ${workflow}`);
  },
};
