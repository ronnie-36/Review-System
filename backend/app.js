// Builds the Express app. bin/www.js starts the server; tests import the app directly.
import express from "express";
import cors from "cors";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import logger from "morgan";
import config from "./config/env.js";
import passport from "./middleware/passport.js";
import { loadUser } from "./middleware/auth.js";
import { errorHandler, notFound, requireJson } from "./middleware/errors.js";
import { requireProxy } from "./middleware/proxy.js";
import { apiLimiter } from "./middleware/rateLimits.js";
import authRouter from "./routes/auth.js";
import passkeyRouter from "./routes/passkey.js";
import reviewRouter from "./routes/review.js";
import orgRouter from "./routes/org.js";
import profileRouter from "./routes/profile.js";
import moderationRouter from "./routes/moderation.js";
import adminRouter from "./routes/admin.js";

const app = express();

app.set("trust proxy", config.TRUST_PROXY);
app.disable("x-powered-by");

app.use(helmet());
app.use(cors({ origin: config.FRONTEND_LINK, credentials: true }));
if (config.NODE_ENV !== "test") app.use(logger(config.isProduction ? "combined" : "dev"));
app.use(apiLimiter);
app.use(express.json({ limit: "32kb" }));
app.use(cookieParser());
app.use(requireJson);
app.use(passport.initialize());
app.use(loadUser);

app.get("/health", (req, res) => res.json({ status: "ok" }));
app.use(requireProxy);
app.use("/auth/passkey", passkeyRouter);
app.use("/auth", authRouter);
app.use("/review", reviewRouter);
app.use("/org", orgRouter);
app.use("/profile", profileRouter);
app.use("/moderation", moderationRouter);
app.use("/admin", adminRouter);

app.use(notFound);
app.use(errorHandler);

export default app;
