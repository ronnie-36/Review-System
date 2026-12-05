-- Starstone off-chain schema (MySQL 8 / TiDB compatible).
-- Reviews themselves live on Solana + IPFS; MySQL holds accounts and organization metadata.
-- Docker Compose mounts this file as an init script, so it runs once on a fresh volume.

CREATE DATABASE IF NOT EXISTS `reviewsystem` DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
USE `reviewsystem`;

CREATE TABLE IF NOT EXISTS `users` (
  `id`        varchar(32)  NOT NULL,
  `firstName` varchar(100) DEFAULT NULL,
  `lastName`  varchar(100) DEFAULT NULL,
  -- NULL (not '') when absent, so the UNIQUE indexes allow many users without one.
  `email`     varchar(255) DEFAULT NULL,
  `phone`     varchar(20)  DEFAULT NULL,  -- E.164, e.g. +919876543210
  -- Optional public username (lowercase). Shown on reviews instead of the generated pseudonym.
  `username`  varchar(20)  DEFAULT NULL,
  -- The user's public on-chain account (user PDA, base58) = `author` on reviews. Stored with the
  -- username so reviews can show it; NULL until a username is set.
  `authorAddress` varchar(44) DEFAULT NULL,
  `createdAt` timestamp    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `users_email_unique` (`email`),
  UNIQUE KEY `users_phone_unique` (`phone`),
  UNIQUE KEY `users_username_unique` (`username`),
  UNIQUE KEY `users_author_unique` (`authorAddress`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `Organization` (
  `orgID`     varchar(32)   NOT NULL,
  -- Pseudonymous ID used for the org's on-chain account (services/chainId.js).
  `chainID`   char(32)      NOT NULL,
  -- The org's on-chain account address (PDA of chainID under the current program, base58).
  -- Reviews reference this address, so it maps a review back to its org.
  `chainAddress` varchar(44) NOT NULL,
  `placeID`   varchar(512)  NOT NULL,   -- Google Places ID
  `name`      varchar(255)  DEFAULT NULL,
  `loc_lat`   double        DEFAULT NULL,
  `loc_long`  double        DEFAULT NULL,
  `phone`     varchar(45)   DEFAULT NULL,
  `address`   varchar(512)  DEFAULT NULL,
  `email`     varchar(255)  DEFAULT NULL,
  `website`   varchar(2048) DEFAULT NULL,
  -- Totals of each person's CURRENT review (one per person; see the one-review rule). Derived
  -- from the chain; scripts/recompute-ratings.js rebuilds them.
  `ratingSum`   int unsigned NOT NULL DEFAULT 0,
  `ratingCount` int unsigned NOT NULL DEFAULT 0,
  `createdAt` timestamp     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`orgID`),
  UNIQUE KEY `org_chain_unique` (`chainID`),
  UNIQUE KEY `org_chain_address_unique` (`chainAddress`),
  UNIQUE KEY `org_place_unique` (`placeID`),
  KEY `org_location` (`loc_lat`, `loc_long`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
