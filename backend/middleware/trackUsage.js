import UsageEvent from "../models/UsageEvent.js";

const getRequestIp = (req) => {
  return req.ip || req.socket?.remoteAddress || "unknown";
};

export const trackUsage = (type = "api") => (req, res, next) => {
  const startedAt = Date.now();

  res.on("finish", () => {
    if (res.statusCode >= 500) return;

    // Strip query parameters to avoid persisting any accidental sensitive query values
    const cleanPath = (req.originalUrl || "").split("?")[0].slice(0, 200);

    UsageEvent.create({
      type,
      path: cleanPath,
      method: req.method,
      statusCode: res.statusCode,
      ip: getRequestIp(req),
      userAgent: String(req.headers["user-agent"] || "").slice(0, 250),
      durationMs: Date.now() - startedAt,
    }).catch(() => {});
  });

  next();
};
