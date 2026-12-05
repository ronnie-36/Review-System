import { getPool, query } from "../config/db.js";

const COLUMNS = "id, firstName, lastName, email, phone, username";

const first = (rows) => rows[0] ?? null;

export const findById = async (id) =>
  first(await query(`SELECT ${COLUMNS} FROM users WHERE id = ?`, [id]));

export const findByEmail = async (email) =>
  first(await query(`SELECT ${COLUMNS} FROM users WHERE email = ?`, [email]));

export const findByPhone = async (phone) =>
  first(await query(`SELECT ${COLUMNS} FROM users WHERE phone = ?`, [phone]));

export async function create({ id, firstName = null, lastName = null, email = null, phone = null }) {
  await query(
    "INSERT INTO users (id, firstName, lastName, email, phone) VALUES (?, ?, ?, ?, ?)",
    [id, firstName, lastName, email, phone]
  );
  return { id, firstName, lastName, email, phone };
}

export async function setPhone(id, phone) {
  await query("UPDATE users SET phone = ? WHERE id = ?", [phone, id]);
}

export async function remove(id) {
  await query("DELETE FROM users WHERE id = ?", [id]);
}

/**
 * A Google sign-in created `stub` (no phone yet), then the user verified a phone that already
 * belongs to `target` (a phone-only account). Move the Google profile onto `target` and delete
 * the stub, atomically. The stub goes first so the unique email index doesn't collide.
 */
export async function mergeGoogleStubInto(stub, target) {
  const conn = await getPool().getConnection();
  try {
    await conn.beginTransaction();
    await conn.query("DELETE FROM users WHERE id = ?", [stub.id]);
    await conn.query(
      "UPDATE users SET email = ?, firstName = ?, lastName = ? WHERE id = ?",
      [stub.email, stub.firstName, stub.lastName, target.id]
    );
    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

/** The subset of a user that is safe to send to the browser. */
export const toPublicProfile = (user) => ({
  id: user.id,
  firstName: user.firstName,
  lastName: user.lastName,
  email: user.email,
  phone: user.phone,
  hasPhone: Boolean(user.phone),
  username: user.username ?? null,
});

// --- Public profiles ----------------------------------------------------------------------------

/**
 * Sets (or with null, removes) a user's public username, recording their author address with it.
 * Returns false if another user has that username.
 */
export async function setUsername(id, username, authorAddress) {
  try {
    await query("UPDATE users SET username = ?, authorAddress = ? WHERE id = ?", [username, authorAddress, id]);
    return true;
  } catch (err) {
    if (err.code === "ER_DUP_ENTRY") return false;
    throw err;
  }
}

/** Usernames by author address, for the addresses that have one. */
export async function usernamesByAuthor(addresses) {
  const unique = [...new Set(addresses)].filter(Boolean);
  if (unique.length === 0) return new Map();
  const rows = await query(
    `SELECT authorAddress, username FROM users WHERE username IS NOT NULL AND authorAddress IN (${unique.map(() => "?").join(", ")})`,
    unique
  );
  return new Map(rows.map((r) => [r.authorAddress, r.username]));
}
