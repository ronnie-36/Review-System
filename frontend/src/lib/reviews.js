/**
 * Nests each person's earlier (replaced) reviews under their current one.
 *
 * Input is newest first, as the API returns it. A person's current review is always newer than
 * their earlier ones, so it has already been seen by the time an earlier one comes up. Reviews
 * from before the one-review rule all count as current and stay separate.
 */
export function groupReviews(list) {
  const groups = [];
  const currentByAuthor = new Map();
  for (const review of list) {
    if (review.current === false && currentByAuthor.has(review.author)) {
      currentByAuthor.get(review.author).earlier.push(review);
      continue;
    }
    const group = { ...review, earlier: [] };
    groups.push(group);
    if (review.current !== false) currentByAuthor.set(review.author, group);
  }
  return groups;
}

/**
 * My reviews: one card per place. The newest review of each place leads and the person's
 * earlier reviews of it are folded underneath (input newest first).
 */
export function groupByPlace(list) {
  const groups = [];
  const byOrg = new Map();
  for (const review of list) {
    const key = review.orgID ?? review.reviewID;
    const group = byOrg.get(key);
    if (group) {
      group.earlier.push(review);
      continue;
    }
    const lead = { ...review, earlier: [] };
    byOrg.set(key, lead);
    groups.push(lead);
  }
  return groups;
}
