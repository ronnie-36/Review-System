-- Server-side sessions (sign out ends a session everywhere it was copied; "Remember me").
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
