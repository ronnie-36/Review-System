// Sets up the production database (TiDB) and copies your places and accounts into it from the
// local Docker MySQL. Reviews live on-chain and on IPFS, but each review points to its place
// through Organization.chainAddress, so the places must come along.
//
//   node deploy/copy-db.mjs            show what would be copied (changes nothing)
//   node deploy/copy-db.mjs --apply    create the tables (if missing) and copy (existing rows are kept)
//
// Reads the local connection from backend/.env and TiDB's from backend/.env.production.
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(join(ROOT, "backend/package.json"));
const dotenv = require("dotenv");
const mysql = require("mysql2/promise");
const read = (file) => (existsSync(file) ? dotenv.parse(readFileSync(file)) : {});
const local = read(join(ROOT, "backend/.env"));
const prod = { ...local, ...read(join(ROOT, "backend/.env.production")) };
const apply = process.argv.includes("--apply");
if (!prod.DB_HOST || prod.DB_HOST === local.DB_HOST) throw new Error("Put the TiDB connection in backend/.env.production first.");

const connect = (env, { ssl, multi = false } = {}) =>
  mysql.createConnection({
    host: env.DB_HOST,
    port: Number(env.DB_PORT ?? 3306),
    user: env.DB_USERNAME,
    password: env.DB_PASSWORD,
    database: multi ? undefined : env.DB_NAME,
    ssl: ssl ? { minVersion: "TLSv1.2", rejectUnauthorized: true } : undefined,
    allowPublicKeyRetrieval: !ssl && env.DB_ALLOW_PUBLIC_KEY_RETRIEVAL === "true",
    multipleStatements: multi,
    supportBigNumbers: true,
    bigNumberStrings: true,
  });

// Users first (reports reference them), test accounts left out.
const TABLES = [
  ["users", "WHERE id NOT LIKE 'zzSeed%' AND id NOT LIKE 'zzScreenshot%'"],
  ["Organization", ""],
  ["ReviewReport", "WHERE reporterId NOT LIKE 'zzSeed%'"],
  ["ReviewHide", ""],
  ["ModerationLog", ""],
];

const src = await connect(local);
const counts = {};
const rows = {};
for (const [table, where] of TABLES) {
  [rows[table]] = await src.query(`SELECT * FROM \`${table}\` ${where}`);
  counts[table] = rows[table].length;
}
await src.end();
console.log("Local rows to copy:", counts);
if (!apply) {
  console.log("Dry run. Run with --apply to create the tables on TiDB and copy these rows.");
  process.exit(0);
}

const schema = readFileSync(join(ROOT, "backend/schema/reviewsystem.sql"), "utf8").replaceAll("`reviewsystem`", `\`${prod.DB_NAME}\``);
const admin = await connect(prod, { ssl: true, multi: true });
await admin.query(schema); // CREATE ... IF NOT EXISTS: safe on an existing database
await admin.end();

const dst = await connect(prod, { ssl: true });
for (const [table] of TABLES) {
  let copied = 0;
  for (const row of rows[table]) {
    const cols = Object.keys(row);
    const [result] = await dst.query(
      `INSERT IGNORE INTO \`${table}\` (${cols.map((c) => `\`${c}\``).join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`,
      cols.map((c) => row[c])
    );
    copied += result.affectedRows;
  }
  console.log(`${table}: ${copied} copied, ${rows[table].length - copied} already there`);
}
await dst.end();
