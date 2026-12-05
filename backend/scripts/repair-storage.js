#!/usr/bin/env node
// Works through the IPFS repair queue once (copies that failed to store with Pinata or Filebase)
// and exits. Run on a schedule in production (Cloud Run Job "starstone-repair", see deploy/).
import { closePool } from "../config/db.js";
import { closeRedis } from "../config/redis.js";
import { processReplicationQueue } from "../services/ipfsService.js";

try {
  const { done, failed, skipped } = await processReplicationQueue();
  console.log(`IPFS repair queue: ${done} repaired, ${failed} still failing, ${skipped} waiting (media backup off)`);
  if (failed) process.exitCode = 1;
} finally {
  await Promise.all([closePool().catch(() => {}), closeRedis()]);
}
