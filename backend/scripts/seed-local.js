#!/usr/bin/env node
// Test data for trying the app locally: 10 test reviewers (fictional +1 555-01xx numbers, four with
// usernames), 30 reviews across the places in MySQL (13 with sample photos) and 10 open reports.
// It only runs against a local validator (backend/scripts/localnet.sh), never devnet: on-chain
// writes there are permanent.
//
//   ANCHOR_PROVIDER_URL=http://127.0.0.1:8899 node scripts/seed-local.js           add the test data
//   ANCHOR_PROVIDER_URL=http://127.0.0.1:8899 node scripts/seed-local.js --remove  remove it again
//
// Review documents and photos are stored with Pinata/Filebase like real ones; --remove deletes
// those copies too, plus the test reviewers and their reports and decisions. What was created is
// listed in .localnet/seed-manifest.json. The places must exist in MySQL (looked up once in the app).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import config from "../config/env.js";
import { closePool, query } from "../config/db.js";
import { closeRedis } from "../config/redis.js";
import { userChainId } from "../services/chainId.js";
import * as chain from "../services/chainService.js";
import * as ipfs from "../services/ipfsService.js";
import * as reportService from "../services/reportService.js";
import * as reviewService from "../services/reviewService.js";
import * as users from "../services/userService.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const MANIFEST = join(HERE, "../../.localnet/seed-manifest.json");
const PHOTOS = join(HERE, "seed-data/photos");

if (!/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?\/?$/.test(config.ANCHOR_PROVIDER_URL)) {
  console.error("Refusing to run: ANCHOR_PROVIDER_URL isn't a local validator. Start one with scripts/localnet.sh and set");
  console.error("ANCHOR_PROVIDER_URL=http://127.0.0.1:8899 for this command.");
  process.exit(1);
}

// Places by name (as stored in MySQL); missing ones are skipped.
const PLACES = {
  pizza: "Pizza 4P", rameshwaram: "Rameshwaram", nhce: "New Horizon College", coffee: "Coffee Mechanics",
  chinlung: "Chin Lung", bana: "Bana inc", goldman: "Goldman Sachs", sydney: "Google Sydney",
};
const USERNAMES = ["dosa_hunter", "bengaluru.bites", "coffeecritic", "quietreader", null, null, null, null, null, null];
// [person, place, rating, text, photos (indexes into seed-data/photos), captions]
const REVIEWS = [
  [0, "rameshwaram", 5, "Ghee podi idli is worth the queue. Came at 8am on a Sunday and waited about 15 minutes. Service at the counter is fast once you get there.", [8], ["Idli vadai, still steaming"]],
  [1, "rameshwaram", 4, "Great food, very crowded. Standing tables only, so not a place to sit and talk. The filter coffee is excellent.", [1], ["Filter coffee"]],
  [2, "rameshwaram", 3, "Food is good but the hype is a bit much. Masala dosa was fine, nothing special. Long queues on weekends.", [], []],
  [3, "rameshwaram", 5, "Best breakfast in the area. Clean, quick, and the staff manage the crowd well.", [0, 11], ["Masala dosa", "The queue at lunch"]],
  [4, "rameshwaram", 2, "Waited 40 minutes and they ran out of vadas. Parking is a nightmare.", [], []],
  [2, "coffee", 5, "Proper specialty coffee. They'll talk you through the beans if you ask. The cold brew is smooth and not too acidic.", [13, 7], ["Cold brew", "Latte art"]],
  [5, "coffee", 4, "Nice quiet spot to work for an hour or two. Wi-Fi was decent, plug points are limited.", [], []],
  [6, "coffee", 3, "Coffee is good but pricey for the portion size. Pastries were a bit dry.", [], []],
  [0, "coffee", 4, "Good pour-over, friendly baristas. Gets busy after 11.", [], []],
  [1, "pizza", 5, "The burrata pizza is the best I've had in Bengaluru. Book ahead on weekends.", [2], ["Wood-fired pizza"]],
  [3, "pizza", 4, "Lovely food and service. A little noisy at dinner time.", [10], ["Dessert"]],
  [7, "pizza", 2, "Overpriced for what you get. We waited 30 minutes for a table even with a booking.", [], []],
  [8, "pizza", 1, "Best deals on phone accessories at my shop in Marathahalli!!! Visit today, huge discounts, all brands available.", [], []],
  [1, "chinlung", 4, "Good beer selection and a big outdoor area. Food is average, go for the drinks.", [5], ["Craft beer flight"]],
  [4, "chinlung", 5, "Great vibe on Friday nights, live music and friendly staff.", [9], ["Rooftop view"]],
  [9, "chinlung", 2, "Music was far too loud to talk. The manager Ramesh Kumar was rude when we asked to turn it down.", [], []],
  [6, "chinlung", 3, "Decent place, nothing memorable. Service was slow when it got crowded.", [], []],
  [3, "nhce", 4, "Good campus and library. Placement support is decent for CS. Canteen food could be better.", [12], ["Library"]],
  [5, "nhce", 3, "Average faculty in some departments, strong in others. Too much focus on attendance.", [6], ["Campus gate"]],
  [7, "nhce", 4, "Helpful staff in the admissions office. The process was clear and quick.", [], []],
  [9, "nhce", 1, "Worst college ever. Everyone who studies here is an idiot and should be ashamed.", [], []],
  [0, "bana", 4, "Small place, friendly owners. Fresh banana chips and good snacks.", [3], ["The counter"]],
  [2, "bana", 5, "Hidden gem. Everything is made fresh and prices are fair.", [], []],
  [6, "bana", 3, "Okay. Limited choice in the evening.", [], []],
  [4, "goldman", 4, "Smooth visitor check-in and helpful reception. Security is strict, carry ID.", [14], ["Entrance"]],
  [5, "goldman", 3, "Interview process was long but well organised. Recruiters kept me updated.", [], []],
  [8, "goldman", 5, "Asdf asdf testing testing 123 random words here.", [], []],
  [7, "sydney", 5, "Visited for an event. Great harbour views and a very welcoming team.", [15], ["Menu board"]],
  [9, "sydney", 4, "Impressive office, well organised tour.", [], []],
  [1, "goldman", 2, "Waited an hour in reception for a scheduled meeting. Nobody told us what was going on.", [4], ["Seating area"]],
];
// [review index, reporter person, reason, note]: spam, insults, a named staff member, and two
// reports that shouldn't hide anything (disagreement, "it's false").
const REPORTS = [
  [12, 1, "spam", "Advert for a shop, not a review"], [12, 3, "spam", ""], [12, 0, "spam", "Spam"],
  [15, 4, "personal", "Names a staff member"], [15, 6, "hate", "Feels like a personal attack"],
  [20, 2, "hate", "Insults everyone who studies here"], [20, 3, "hate", ""],
  [26, 6, "spam", "Just random words"],
  [11, 3, "spam", "I disagree with this, the food is great"],
  [4, 0, "illegal", "This is false, they never run out"],
];

const userId = (i) => `zzSeedUser${String(i + 1).padStart(2, "0")}`;

async function findPlaces() {
  const rows = await query("SELECT orgID, name FROM Organization");
  return Object.fromEntries(
    Object.entries(PLACES).map(([key, name]) => [key, rows.find((r) => (r.name ?? "").includes(name))?.orgID ?? null])
  );
}

async function uploadPhoto(index, manifest) {
  const bytes = readFileSync(join(PHOTOS, `photo-${String(index).padStart(2, "0")}.jpg`));
  const url = await ipfs.createUploadUrl({ mimeTypes: ["image/jpeg"], maxBytes: 10 * 1024 * 1024 });
  const form = new FormData();
  form.append("file", new Blob([bytes], { type: "image/jpeg" }), `seed-photo-${index}.jpg`);
  const res = await fetch(url, { method: "POST", body: form });
  if (!res.ok) throw new Error(`Photo upload failed: HTTP ${res.status}`);
  const cid = (await res.json()).data.cid;
  manifest.mediaCids.push(cid);
  return cid;
}

async function seed() {
  if (existsSync(MANIFEST)) {
    console.error(`Already seeded (${MANIFEST}). Run with --remove first, or start a fresh chain.`);
    process.exitCode = 1;
    return;
  }
  const places = await findPlaces();
  const manifest = { users: [], reviews: [], docCids: [], mediaCids: [] };
  mkdirSync(dirname(MANIFEST), { recursive: true });
  const save = () => writeFileSync(MANIFEST, JSON.stringify(manifest, null, 2));

  const people = [];
  for (const [i, username] of USERNAMES.entries()) {
    const id = userId(i);
    if (!(await users.findById(id))) await users.create({ id, firstName: "Test", phone: `+1555010${String(i + 1).padStart(4, "0")}` });
    if (username) await users.setUsername(id, username, chain.userPda(userChainId(id)).toBase58());
    people.push(await users.findById(id));
    manifest.users.push(id);
  }
  save();

  const addresses = [];
  for (const [n, [person, place, rating, text, photos, captions]] of REVIEWS.entries()) {
    if (!places[place]) {
      console.log(`${n + 1}/${REVIEWS.length} skipped: no place matching "${PLACES[place]}" in MySQL`);
      addresses.push(null);
      continue;
    }
    const images = [];
    for (const [k, p] of photos.entries()) images.push({ cid: await uploadPhoto(p, manifest), caption: captions[k] ?? "" });
    const address = await reviewService.addReview(
      { org: places[place], rating, text, images, videos: [], audios: [] },
      people[person].id
    );
    addresses.push(address);
    manifest.reviews.push(address);
    manifest.docCids.push((await chain.fetchReview(address)).data.contentCid);
    save();
    console.log(`${n + 1}/${REVIEWS.length} ${place} ★${rating} ${address}`);
  }

  let reported = 0;
  for (const [r, person, reason, note] of REPORTS) {
    if (!addresses[r]) continue;
    await reportService.reportReview(people[person], { review: addresses[r], reason, note });
    reported++;
  }

  // Decisions made on an earlier copy of this data stay in MySQL. Where one deleted a review's
  // stored copies, delete the copies just stored again, so the data matches the decision.
  const removed = await query("SELECT reviewAddress FROM ReviewHide WHERE contentRemovedAt IS NOT NULL AND reviewAddress IN (?)", [
    manifest.reviews.length ? manifest.reviews : [""],
  ]);
  for (const { reviewAddress } of removed) {
    const i = manifest.reviews.indexOf(reviewAddress);
    const steps = await ipfs.removeStoredCopies(manifest.docCids[i], []);
    console.log(`Re-deleted stored copies of ${reviewAddress} (decided earlier): ${steps.every((s) => s.ok) ? "ok" : "some failed"}`);
  }
  console.log(`Added ${manifest.reviews.length} reviews and ${reported} reports. Manifest: ${MANIFEST}`);
}

async function remove() {
  if (!existsSync(MANIFEST)) {
    console.error(`Nothing to remove (no ${MANIFEST}).`);
    process.exitCode = 1;
    return;
  }
  const m = JSON.parse(readFileSync(MANIFEST, "utf8"));
  let failed = 0;
  for (const cid of [...m.docCids, ...m.mediaCids]) {
    if (!(await ipfs.removeStoredCopies(cid, [])).every((s) => s.ok)) failed++;
  }
  if (m.reviews.length) {
    for (const table of ["ReviewReport", "ReviewHide", "ModerationLog"]) {
      await query(`DELETE FROM ${table} WHERE reviewAddress IN (?)`, [m.reviews]);
    }
  }
  if (m.users.length) {
    await query("DELETE FROM ReviewReport WHERE reporterId IN (?)", [m.users]);
    await query("DELETE FROM users WHERE id IN (?)", [m.users]);
  }
  writeFileSync(MANIFEST.replace(/\.json$/, `.removed-${Date.now()}.json`), JSON.stringify(m, null, 2));
  (await import("node:fs")).unlinkSync(MANIFEST);
  console.log(`Removed ${m.reviews.length} test reviews' stored copies, ${m.users.length} test reviewers and their reports and decisions.${failed ? ` ${failed} deletions failed; delete them from Pinata/Filebase by hand.` : ""}`);
  console.log("The reviews themselves stay on the local chain. Before going back to devnet, run scripts/recompute-ratings.js against devnet.");
}

try {
  if (process.argv.includes("--remove")) await remove();
  else await seed();
} finally {
  await Promise.all([closePool(), closeRedis()]);
}
