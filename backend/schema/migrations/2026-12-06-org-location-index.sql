-- For databases created before 2026-12-06: index used by GET /org/nearby.
ALTER TABLE `Organization` ADD KEY `org_location` (`loc_lat`, `loc_long`);
