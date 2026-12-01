import "./config/polyfills.js";
import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import zlib from "zlib";
import cluster from "cluster";
import os from "os";

import connectDB from "./config/db.js";
import authRoutes from "./routes/authRoutes.js";
import userRoutes from "./routes/userRoutes.js";
import analyzeRoutes from "./routes/analyzeRoutes.js";
import newsRoutes from "./routes/newsRoutes.js";
import adminRoutes from "./routes/adminRoutes.js";
import cricketRoutes from "./routes/cricketRoutes.js";
import paymentRoutes from "./routes/paymentRoutes.js";
import travelRoutes from "./routes/travelRoutes.js";

import { trackUsage } from "./middleware/trackUsage.js";
import { rateLimiter } from "./middleware/rateLimiter.js";
import {
  securityHeaders,
  sanitizeRequest,
  isAllowedOrigin,
  getJwtSecret,
} from "./middleware/security.js";

dotenv.config();

// Validate JWT secret readiness at boot
getJwtSecret();

const PORT = process.env.PORT || 5000;
const ENABLE_CLUSTER = process.env.CLUSTER_MODE === "true" && cluster.isPrimary;

// Multi-Core CPU Worker Clustering for High Scale Production
if (ENABLE_CLUSTER) {
  const numCPUs = os.cpus().length;
  console.log(`Primary Master Process ${process.pid} is running. Forking ${numCPUs} CPU workers... 🚀`);

  for (let i = 0; i < numCPUs; i++) {
    cluster.fork();
  }

  cluster.on("exit", (worker) => {
    console.log(`Worker process ${worker.process.pid} died. Forking replacement worker...`);
    cluster.fork();
  });
} else {
  const app = express();

  // Disable framework fingerprint header
  app.disable("x-powered-by");

  // Configure proxy trust only when explicitly running behind a trusted reverse proxy (Railway / Render / Nginx)
  if (process.env.TRUST_PROXY === "true" || process.env.RAILWAY_ENVIRONMENT || process.env.RENDER) {
    app.set("trust proxy", 1);
  }

  // Apply hardened HTTP security headers
  app.use(securityHeaders);

  // Strict CORS Policy with Origin Allowlist
  app.use(
    cors({
      origin: (origin, callback) => {
        if (isAllowedOrigin(origin)) {
          return callback(null, true);
        }
        return callback(new Error("CORS_NOT_ALLOWED"));
      },
      methods: ["GET", "POST", "PUT", "DELETE", "PATCH", "OPTIONS"],
      allowedHeaders: ["Content-Type", "Authorization", "X-Requested-With"],
      credentials: false,
      maxAge: 86400,
    })
  );

  // High-Throughput Gzip Compression Middleware
  app.use((req, res, next) => {
    if (req.method === "OPTIONS") return next();
    const acceptEncoding = req.headers["accept-encoding"] || "";
    if (!acceptEncoding.includes("gzip")) return next();

    const originalSend = res.send;
    res.send = function (body) {
      if ((typeof body === "string" || Buffer.isBuffer(body)) && res.statusCode >= 200 && res.statusCode < 300) {
        try {
          const compressed = zlib.gzipSync(body);
          res.setHeader("Content-Encoding", "gzip");
          res.setHeader("Vary", "Accept-Encoding");
          res.setHeader("Content-Length", compressed.length);
          return originalSend.call(this, compressed);
        } catch (err) {
          console.error("Gzip compression error:", err);
        }
      }
      return originalSend.call(this, body);
    };
    next();
  });

  // Body Parsing with Payload Boundaries
  app.use(express.json({ limit: "8mb" }));
  app.use(express.urlencoded({ limit: "8mb", extended: true }));

  // Sanitize incoming JSON/query/params against NoSQL Injection & Prototype Pollution
  app.use(sanitizeRequest);

  // Global Rate Limiter & DDoS Protection (240 requests per minute per IP)
  app.use(rateLimiter({ windowMs: 60000, maxRequests: 240 }));

  // Usage Tracking & Metrics
  app.use("/api", trackUsage("api"));

  // Strictly Scoped Rate Limiting on Sensitive Routes
  app.use("/api/auth", rateLimiter({ windowMs: 60000, maxRequests: 30 }), authRoutes);
  app.use("/api/analyze", rateLimiter({ windowMs: 60000, maxRequests: 25 }), analyzeRoutes);
  app.use("/api/payments", rateLimiter({ windowMs: 60000, maxRequests: 30 }), paymentRoutes);
  app.use("/api/admin", rateLimiter({ windowMs: 60000, maxRequests: 120 }), adminRoutes);
  app.use("/api/travel", rateLimiter({ windowMs: 60000, maxRequests: 45 }), travelRoutes);

  // Public / User API Routes
  app.use("/api/users", userRoutes);
  app.use("/api/news", newsRoutes);
  app.use("/api/cricket", cricketRoutes);

  // Health Check Endpoint (minimal non-sensitive surface)
  app.get("/", (_req, res) => {
    res.status(200).json({
      status: "online",
      service: "Vedix.AI Engine",
    });
  });

  // 404 Handler
  app.use((_req, res) => {
    res.status(404).json({
      success: false,
      message: "Endpoint not found",
    });
  });

  // Global Error Handler (never leak internal error stacks or CORS internals)
  app.use((err, _req, res, _next) => {
    if (err?.message === "CORS_NOT_ALLOWED") {
      return res.status(403).json({
        success: false,
        message: "Origin not permitted by security policy.",
      });
    }

    if (err?.type === "entity.too.large") {
      return res.status(413).json({
        success: false,
        message: "Request payload exceeds maximum allowed size.",
      });
    }

    if (err?.code === "LIMIT_FILE_SIZE") {
      return res.status(413).json({
        success: false,
        message: "Uploaded file exceeds 12MB limit.",
      });
    }

    console.error("Unhandled Server Error:", err?.message || err);
    return res.status(500).json({
      success: false,
      message: "An unexpected server error occurred.",
    });
  });

  app.listen(PORT, () => {
    console.log(`Process ${process.pid} listening on port ${PORT} ✅`);
  });

  // Connect MongoDB Pool
  connectDB();
}
