#!/usr/bin/env node
// Scheduled upkeep, run once and exit (Cloud Run Job "starstone-repair", every 6 hours, see deploy/):
// 1. works through the IPFS repair queue (copies that failed to store with Pinata or Filebase);
// 2. deletes expired sign-in sessions;
// 3. checks the server wallet's balance. Below WALLET_LOW_SOL it logs a `wallet_low` warning, which
//    a Cloud Monitoring alert turns into an email (deploy/setup-monitoring.sh).
// Logs are JSON lines, which Cloud Logging reads as structured entries with a severity.
import { pathToFileURL } from "node:url";
import config from "../config/env.js";
import { closePool } from "../config/db.js";
import { closeRedis } from "../config/redis.js";
import { walletBalance } from "../services/chainService.js";
import { removeExpired } from "../services/sessionService.js";
import { processReplicationQueue } from "../services/ipfsService.js";

const log = (severity, message, fields = {}) => console.log(JSON.stringify({ severity, message, ...fields }));

/** What the wallet check found, as a log entry. Exported for tests. */
export function walletReport({ address, sol }, lowSol = config.WALLET_LOW_SOL) {
  const balance = `${sol.toFixed(3)} SOL`;
  return sol < lowSol
    ? ["WARNING", `Server wallet is low: ${balance} (alert below ${lowSol}). Top it up: https://faucet.solana.com`, { event: "wallet_low", address, sol }]
    : ["INFO", `Server wallet: ${balance}`, { event: "wallet_ok", address, sol }];
}

async function main() {
  try {
    const { done, failed, skipped } = await processReplicationQueue();
    log(failed ? "ERROR" : "INFO", `IPFS repair queue: ${done} repaired, ${failed} still failing, ${skipped} waiting (media backup off)`);
    if (failed) process.exitCode = 1;
  } catch (err) {
    log("ERROR", `IPFS repair failed: ${err.message}`);
    process.exitCode = 1;
  }
  try {
    log("INFO", `Expired sessions deleted: ${await removeExpired()}`);
  } catch (err) {
    log("ERROR", `Couldn't delete expired sessions: ${err.message}`);
    process.exitCode = 1;
  }
  try {
    log(...walletReport(await walletBalance()));
  } catch (err) {
    log("ERROR", `Couldn't read the wallet balance: ${err.message}`, { event: "wallet_unknown" });
    process.exitCode = 1;
  } finally {
    await Promise.all([closePool().catch(() => {}), closeRedis()]);
  }
}

// Run only as a script, so tests can import walletReport.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
