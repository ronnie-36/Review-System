-- Reports, hidden reviews and the public moderation log.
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
