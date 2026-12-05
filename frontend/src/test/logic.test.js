import { describe, expect, it } from "vitest";
import { groupByPlace, groupReviews } from "../lib/reviews.js";
import { safeNext } from "../lib/next.js";
import { explorerUrl, formatRating, maskPhone, reviewCountLabel } from "../lib/format.js";

describe("groupReviews", () => {
  it("folds a person's earlier reviews under their current one", () => {
    const list = [
      { reviewID: "c", author: "B", current: true },
      { reviewID: "b", author: "A", current: true },
      { reviewID: "a", author: "A", current: false },
    ];
    const groups = groupReviews(list);
    expect(groups.map((g) => g.reviewID)).toEqual(["c", "b"]);
    expect(groups[1].earlier.map((r) => r.reviewID)).toEqual(["a"]);
  });
  it("keeps an earlier review on its own when the current one is on another page", () => {
    const groups = groupReviews([{ reviewID: "a", author: "A", current: false }]);
    expect(groups).toHaveLength(1);
    expect(groups[0].current).toBe(false);
  });
});

describe("groupByPlace", () => {
  it("stacks a person's reviews of the same place under the newest", () => {
    const groups = groupByPlace([
      { reviewID: "3", orgID: "A" },
      { reviewID: "2", orgID: "B" },
      { reviewID: "1", orgID: "A" },
    ]);
    expect(groups.map((g) => g.reviewID)).toEqual(["3", "2"]);
    expect(groups[0].earlier.map((r) => r.reviewID)).toEqual(["1"]);
  });
});

describe("safeNext", () => {
  it("allows same-site paths only", () => {
    expect(safeNext("/place/abc/review")).toBe("/place/abc/review");
    for (const bad of ["//evil.com", "https://evil.com", "/\\evil.com", "javascript:alert(1)", null, ""]) {
      expect(safeNext(bad)).toBeNull();
    }
  });
});

describe("format", () => {
  it("formats ratings, counts, phones and proof links", () => {
    expect(formatRating(3.456)).toBe("3.5");
    expect(formatRating(null)).toBeNull();
    expect(reviewCountLabel(0)).toBe("No reviews yet");
    expect(reviewCountLabel(1)).toBe("1 review");
    expect(maskPhone("+919876543210")).toBe("+91 ••••• •3210");
    expect(explorerUrl("Abc")).toBe("https://explorer.solana.com/address/Abc?cluster=devnet");
  });
});

import { avatarSpec, displayName, pseudonym } from "../lib/identity.js";

describe("identity", () => {
  const a = "9xkpaNAkmRK3iGxy22TYxuGSbFc9XTu9F1nN1A3sEgV1";
  it("gives each address a stable pseudonym and avatar", () => {
    expect(pseudonym(a)).toBe(pseudonym(a));
    expect(pseudonym(a)).toMatch(/^[A-Z][a-z]+ [A-Z][a-z]+ \d{2}$/);
    expect(pseudonym(a)).not.toBe(pseudonym("BPbL" + a.slice(4)));
    expect(avatarSpec(a)).toEqual(avatarSpec(a));
    expect(avatarSpec(a).cells.length).toBeGreaterThan(0);
  });
  it("prefers a chosen username", () => {
    expect(displayName(a, "ravi_k")).toBe("ravi_k");
    expect(displayName(a, null)).toBe(pseudonym(a));
  });
});

describe("avatars", () => {
  it("are never sparse", () => {
    for (let i = 0; i < 300; i++) {
      const address = `Addr${i}x${(i * 7919).toString(36)}`;
      const unique = new Set(avatarSpec(address).cells.map(([x, y]) => `${x},${y}`));
      expect(unique.size).toBeGreaterThanOrEqual(8); // 6+ of 15 pattern cells, mirrored
    }
  });
});
