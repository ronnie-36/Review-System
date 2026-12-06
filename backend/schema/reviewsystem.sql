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

-- Reports and hiding (services/reportService.js). A hidden review stays on-chain and keeps
-- counting in the rating; the site shows a placeholder with the reason instead of its content.
-- Every decision is written to ModerationLog, which is public (GET /moderation/log).
CREATE TABLE IF NOT EXISTS `ReviewReport` (
  `id`            bigint unsigned NOT NULL AUTO_INCREMENT,
  `reviewAddress` varchar(44)  NOT NULL,   -- the review's on-chain address
  `reporterId`    varchar(32)  NOT NULL,   -- users.id; never shown publicly
  `orgID`         varchar(32)  DEFAULT NULL,  -- the reviewed place (filtering on the admin page)
  `reason`        varchar(20)  NOT NULL,   -- lib/validation.js REPORT_REASONS
  `note`          varchar(300) DEFAULT NULL,
  `createdAt`     timestamp    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `resolvedAt`    timestamp    NULL DEFAULT NULL,  -- set when a decision is logged
  PRIMARY KEY (`id`),
  UNIQUE KEY `report_once` (`reviewAddress`, `reporterId`),
  KEY `report_open` (`resolvedAt`, `reviewAddress`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `ReviewHide` (
  `reviewAddress` varchar(44) NOT NULL,
  `reason`        varchar(20) NOT NULL,
  `hiddenAt`      timestamp   NOT NULL DEFAULT CURRENT_TIMESTAMP,
  -- Set when our stored copies (IPFS pins, caches) were deleted: serious cases only, final.
  `contentRemovedAt` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`reviewAddress`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `ModerationLog` (
  `id`            bigint unsigned NOT NULL AUTO_INCREMENT,
  `action`        varchar(10)  NOT NULL,   -- hide | restore | keep | remove (stored copies deleted)
  `reviewAddress` varchar(44)  NOT NULL,
  `orgID`         varchar(32)  DEFAULT NULL,
  `reason`        varchar(20)  DEFAULT NULL,
  `note`          varchar(500) NOT NULL,   -- public explanation
  `reportCount`   int unsigned NOT NULL DEFAULT 0,
  `adminId`       varchar(32)  DEFAULT NULL,  -- users.id of who decided; never shown publicly
  `createdAt`     timestamp    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `log_review` (`reviewAddress`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Signed-in sessions. The session cookie (a signed JWT) names one row; signing out deletes it, so a
-- copied cookie stops working too. Expired rows are deleted by the scheduled job.
CREATE TABLE IF NOT EXISTS `UserSession` (
  `sid`       char(32)    NOT NULL,   -- random; in the cookie
  `userId`    varchar(32) NOT NULL,   -- users.id
  `remember`  tinyint(1)  NOT NULL DEFAULT 0,  -- "Remember me": the longer lifetime
  `createdAt` timestamp   NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `expiresAt` timestamp   NOT NULL,
  PRIMARY KEY (`sid`),
  KEY `session_user` (`userId`),
  KEY `session_expiry` (`expiresAt`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Passkeys (WebAuthn): sign in with a fingerprint, face or device PIN instead of a text. Only the
-- public key is stored; the private key never leaves the person's device or password manager.
CREATE TABLE IF NOT EXISTS `Passkey` (
  `credentialId` varchar(255)    NOT NULL,   -- base64url
  `userId`       varchar(32)     NOT NULL,   -- users.id
  `publicKey`    varbinary(1024) NOT NULL,   -- COSE public key
  `counter`      bigint unsigned NOT NULL DEFAULT 0,
  `transports`   varchar(255)    DEFAULT NULL,  -- comma-separated hints (internal, hybrid, usb, ...)
  `backedUp`     tinyint(1)      NOT NULL DEFAULT 0,  -- synced to a password manager
  `name`         varchar(60)     NOT NULL,   -- e.g. "Google Password Manager"
  `createdAt`    timestamp       NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `lastUsedAt`   timestamp       NULL DEFAULT NULL,
  PRIMARY KEY (`credentialId`),
  KEY `passkey_user` (`userId`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
