// Signed-in sessions. The cookie is a signed JWT naming a session row; a session is valid only while
// its row exists and hasn't expired, so signing out (one device or all) really ends it, even for a
// copy of the cookie. The store is swappable so tests run without a database.
import { nanoid } from "nanoid";
import config from "../config/env.js";
import { query } from "../config/db.js";

const USER_COLUMNS = "u.id, u.firstName, u.lastName, u.email, u.phone, u.username";

/** How long a session lasts: "Remember me" or the default. */
export const sessionDays = (remember) => (remember ? config.REMEMBER_ME_DAYS : config.JWT_EXPIRES_IN_DAYS);

const sqlStore = {
  async create({ sid, userId, remember, days }) {
    await query(
      "INSERT INTO UserSession (sid, userId, remember, expiresAt) VALUES (?, ?, ?, DATE_ADD(CURRENT_TIMESTAMP, INTERVAL ? DAY))",
      [sid, userId, remember ? 1 : 0, days]
    );
  },
  async findUser(sid, userId) {
    const rows = await query(
      `SELECT ${USER_COLUMNS} FROM UserSession s JOIN users u ON u.id = s.userId
       WHERE s.sid = ? AND s.userId = ? AND s.expiresAt > CURRENT_TIMESTAMP`,
      [sid, userId]
    );
    return rows[0] ?? null;
  },
  remove: (sid) => query("DELETE FROM UserSession WHERE sid = ?", [sid]),
  removeAllForUser: (userId) => query("DELETE FROM UserSession WHERE userId = ?", [userId]),
  async removeExpired() {
    const res = await query("DELETE FROM UserSession WHERE expiresAt <= CURRENT_TIMESTAMP");
    return res.affectedRows ?? 0;
  },
};

let store = sqlStore;
/** Tests: replace the database with an in-memory store (or null to restore). */
export const setSessionStore = (s) => {
  store = s ?? sqlStore;
};

/** Starts a session; returns its id. */
export async function create(userId, { remember = false } = {}) {
  const sid = nanoid(32);
  await store.create({ sid, userId, remember, days: sessionDays(remember) });
  return sid;
}

/** The user for a live session, or null (signed out, expired, or not this user's session). */
export const findUser = (sid, userId) => store.findUser(sid, userId);
export const remove = (sid) => store.remove(sid);
export const removeAllForUser = (userId) => store.removeAllForUser(userId);
export const removeExpired = () => store.removeExpired();

/** An in-memory store, for tests. `users` maps id -> user row. */
export function memoryStore(users = new Map()) {
  const sessions = new Map();
  return {
    sessions,
    users,
    async create({ sid, userId, remember, days }) {
      sessions.set(sid, { userId, remember, expiresAt: Date.now() + days * 86_400_000 });
    },
    async findUser(sid, userId) {
      const s = sessions.get(sid);
      return s && s.userId === userId && s.expiresAt > Date.now() ? (users.get(userId) ?? null) : null;
    },
    async remove(sid) {
      sessions.delete(sid);
    },
    async removeAllForUser(userId) {
      for (const [sid, s] of sessions) if (s.userId === userId) sessions.delete(sid);
    },
    async removeExpired() {
      let n = 0;
      for (const [sid, s] of sessions) if (s.expiresAt <= Date.now()) (sessions.delete(sid), n++);
      return n;
    },
  };
}
