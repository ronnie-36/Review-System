-- For databases created before 2026-12-05 (fresh ones get this from reviewsystem.sql).
-- Then run: node scripts/recompute-ratings.js
ALTER TABLE `Organization`
  ADD COLUMN `ratingSum`   int unsigned NOT NULL DEFAULT 0 AFTER `website`,
  ADD COLUMN `ratingCount` int unsigned NOT NULL DEFAULT 0 AFTER `ratingSum`;
