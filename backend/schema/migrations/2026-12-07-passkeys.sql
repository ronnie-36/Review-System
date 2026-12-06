-- Passkeys (sign in without a text message).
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
