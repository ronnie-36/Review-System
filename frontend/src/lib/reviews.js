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
