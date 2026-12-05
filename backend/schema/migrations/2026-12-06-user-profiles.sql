-- Public profiles: optional username, and the user's on-chain author address it's shown for.
ALTER TABLE `users`
  ADD COLUMN `username` varchar(20) DEFAULT NULL AFTER `phone`,
  ADD COLUMN `authorAddress` varchar(44) DEFAULT NULL AFTER `username`,
  ADD UNIQUE KEY `users_username_unique` (`username`),
  ADD UNIQUE KEY `users_author_unique` (`authorAddress`);
