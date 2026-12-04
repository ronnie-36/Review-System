// Address derivation must match programs/starstone exactly, or every lookup misses.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PROGRAM_ID, PublicKey } from "../config/solana/main.js";
import { configPda, orgPda, reviewPda, userOrgPda, userPda, userReviewPda, REVIEW_COOLDOWN_SECS } from "../services/chainService.js";

const ID = "org-aaaaaaaaaaaaaaaaaaaaaaaaaaaa"; // 32 chars, like a real chain id

const expected = (...seeds) => PublicKey.findProgramAddressSync(seeds, PROGRAM_ID)[0];

test("backend uses the program address from the IDL", () => {
  assert.equal(PROGRAM_ID.toBase58(), "9uhrARiH4dD8xjqhZKMLBtppcrqNvQ5Qgv1VdUoda7Fy");
});

test("PDAs use the program's seeds, with u64 little-endian indexes", () => {
  assert.ok(configPda().equals(expected(Buffer.from("config"))));
  const org = orgPda(ID);
  assert.ok(org.equals(expected(Buffer.from("organization"), Buffer.from(ID))));
  const user = userPda(ID);
  assert.ok(user.equals(expected(Buffer.from("user"), Buffer.from(ID))));

  const le = (n) => {
    const b = Buffer.alloc(8);
    b.writeBigUInt64LE(BigInt(n));
    return b;
  };
  for (const i of [0, 1, 255, 256, 300, 2 ** 40]) {
    assert.ok(reviewPda(org, i).equals(expected(Buffer.from("review"), org.toBuffer(), le(i))), `review ${i}`);
    assert.ok(userReviewPda(user, i).equals(expected(Buffer.from("user_review"), user.toBuffer(), le(i))));
  }
  // The old program used a single byte, so index 256 collided with 0. Not any more.
  assert.ok(!reviewPda(org, 256).equals(reviewPda(org, 0)));
});

test("one-review rule: user_org PDA and cooldown match the program", () => {
  const org = orgPda(ID);
  const user = userPda(ID);
  assert.ok(userOrgPda(user, org).equals(expected(Buffer.from("user_org"), user.toBuffer(), org.toBuffer())));
  assert.ok(!userOrgPda(user, org).equals(userOrgPda(org, user)), "order matters: (user, org)");
  assert.equal(REVIEW_COOLDOWN_SECS, 30 * 24 * 60 * 60);
});
