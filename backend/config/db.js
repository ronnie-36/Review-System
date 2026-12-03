import mysql from "mysql2/promise";
import config from "./env.js";

let pool;

// Created on first use so the app (and tests) can start without a database.
export function getPool() {
  if (!pool) {
    pool = mysql.createPool({
      host: config.DB_HOST,
      port: config.DB_PORT,
      user: config.DB_USERNAME,
      password: config.DB_PASSWORD,
      database: config.DB_NAME,
      ssl: config.DB_SSL === "true" ? { minVersion: "TLSv1.2", rejectUnauthorized: true } : undefined,
      allowPublicKeyRetrieval: config.DB_ALLOW_PUBLIC_KEY_RETRIEVAL === "true",
      waitForConnections: true,
      connectionLimit: 10,
      queueLimit: 0,
      supportBigNumbers: true,
      bigNumberStrings: true,
    });
  }
  return pool;
}

/** Runs a parameterized query and returns the rows (or the result header for writes). */
export async function query(sql, params = []) {
  const [rows] = await getPool().query(sql, params);
  return rows;
}

export async function closePool() {
  if (pool) {
    await pool.end();
    pool = undefined;
  }
}
