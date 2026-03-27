import compression from "compression";
import cookieParser from "cookie-parser";
import cors from "cors";
import express from "express";
import helmet from "helmet";
import morgan from "morgan";
import { env } from "./config/env.js";
import { errorHandler } from "./middleware/error-handler.js";
import { activityRouter } from "./routes/activities.routes.js";
import { authRouter } from "./routes/auth.routes.js";
import { billingRouter, billingWebhookRouter } from "./routes/billing.routes.js";
import { boardRouter } from "./routes/boards.routes.js";
import { cardRouter } from "./routes/cards.routes.js";
import { healthRouter } from "./routes/health.routes.js";
import { licenseRouter, licenseValidationRouter } from "./routes/licenses.routes.js";
import { listRouter } from "./routes/lists.routes.js";
import { notificationRouter } from "./routes/notifications.routes.js";
import { workspaceRouter } from "./routes/workspaces.routes.js";

const app = express();

app.use(
  helmet({
    crossOriginResourcePolicy: false
  })
);

app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin || env.webOrigins.includes(origin)) {
        callback(null, true);
        return;
      }

      callback(new Error("Origin not allowed by CORS"));
    },
    credentials: true
  })
);

app.use(
  compression({
    threshold: 1024
  }) as any
);
app.use(morgan(env.nodeEnv === "production" ? "combined" : "dev"));
app.use(
  express.json({
    limit: "1mb",
    verify: (req, _res, buffer) => {
      const request = req as express.Request;
      if (request.originalUrl.startsWith("/api/v1/billing/webhook")) {
        request.rawBody = buffer.toString("utf8");
      }
    }
  })
);
app.use(cookieParser() as any);

app.use("/api/v1", healthRouter);
app.use("/api/v1", licenseValidationRouter);
app.use("/api/v1/auth", authRouter);
app.use("/api/v1/billing/webhook", billingWebhookRouter);
app.use("/api/v1/billing", billingRouter);
app.use("/api/v1/licenses", licenseRouter);
app.use("/api/v1/workspaces", workspaceRouter);
app.use("/api/v1/boards", boardRouter);
app.use("/api/v1/lists", listRouter);
app.use("/api/v1", cardRouter);
app.use("/api/v1", activityRouter);
app.use("/api/v1/notifications", notificationRouter);

app.use((_req, res) => {
  res.status(404).json({
    error: "NotFound",
    message: "Route not found."
  });
});

app.use(errorHandler);

export { app };
