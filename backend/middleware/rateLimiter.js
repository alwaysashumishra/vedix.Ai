// High-Throughput Per-Scope Token Bucket Rate Limiter Middleware

const MAX_TRACKED_IPS = 15000;

/**
 * Express Rate Limiter Middleware Factory (isolated store per route/scope)
 */
export const rateLimiter = ({
  windowMs = 60000,
  maxRequests = 100,
  message = "Too many requests, please slow down.",
  keyGenerator,
} = {}) => {
  const hits = new Map();

  // Periodic cleanup for this limiter's bucket map
  const cleanupTimer = setInterval(() => {
    const now = Date.now();
    for (const [key, record] of hits.entries()) {
      if (now > record.resetTime) {
        hits.delete(key);
      }
    }
  }, Math.max(30000, Math.min(windowMs, 300000)));

  if (typeof cleanupTimer.unref === "function") {
    cleanupTimer.unref();
  }

  return (req, res, next) => {
    if (req.method === "OPTIONS") return next();

    const baseIp = req.ip || req.socket?.remoteAddress || "unknown";
    const key = typeof keyGenerator === "function" ? keyGenerator(req, baseIp) : baseIp;
    const now = Date.now();

    let record = hits.get(key);

    if (!record || now > record.resetTime) {
      // Prevent unbounded memory growth under distributed flood
      if (hits.size >= MAX_TRACKED_IPS) {
        const oldestKey = hits.keys().next().value;
        if (oldestKey) hits.delete(oldestKey);
      }

      record = {
        count: 1,
        resetTime: now + windowMs,
      };
      hits.set(key, record);
      return next();
    }

    record.count += 1;

    if (record.count > maxRequests) {
      const retryAfter = Math.max(1, Math.ceil((record.resetTime - now) / 1000));
      res.setHeader("Retry-After", retryAfter);
      return res.status(429).json({
        success: false,
        message,
        retryAfterSeconds: retryAfter,
      });
    }

    next();
  };
};
