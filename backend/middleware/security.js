import crypto from "crypto";

const BLOCKED_KEYS = new Set(["__proto__", "constructor", "prototype"]);

/**
 * Recursively strips MongoDB operator keys ($...) and prototype pollution keys
 * in-place so it works safely with Express 5 read-only req.query getters.
 */
const sanitizeValueInPlace = (value, depth = 0) => {
  if (!value || typeof value !== "object" || depth > 12) {
    return value;
  }

  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) {
      sanitizeValueInPlace(value[i], depth + 1);
    }
    return value;
  }

  for (const key of Object.keys(value)) {
    if (BLOCKED_KEYS.has(key) || key.startsWith("$") || key.includes(".")) {
      delete value[key];
      continue;
    }
    sanitizeValueInPlace(value[key], depth + 1);
  }

  return value;
};

/**
 * Middleware: NoSQL injection & prototype pollution protection
 */
export const sanitizeRequest = (req, _res, next) => {
  try {
    if (req.body && typeof req.body === "object") {
      sanitizeValueInPlace(req.body);
    }
    if (req.params && typeof req.params === "object") {
      sanitizeValueInPlace(req.params);
    }
    if (req.query && typeof req.query === "object") {
      sanitizeValueInPlace(req.query);
    }
  } catch {
    // Fail safe without crashing request
  }
  next();
};

/**
 * Middleware: Hardened HTTP security headers (Helmet-equivalent)
 */
export const securityHeaders = (req, res, next) => {
  res.removeHeader("X-Powered-By");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("X-DNS-Prefetch-Control", "off");
  res.setHeader("X-Permitted-Cross-Domain-Policies", "none");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Cross-Origin-Opener-Policy", "same-origin-allow-popups");
  res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(self), geolocation=()");
  res.setHeader("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'");

  if (process.env.NODE_ENV === "production" || req.secure || req.headers["x-forwarded-proto"] === "https") {
    res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  }

  next();
};

/**
 * Build strict CORS origin validator
 */
export const isAllowedOrigin = (origin) => {
  // Requests without Origin (curl/native/same-origin) are permitted; browser CORS enforces Origin
  if (!origin) return true;

  const envOrigins = [
    ...(process.env.ALLOWED_ORIGINS || "").split(","),
    process.env.FRONTEND_URL || "",
    process.env.VITE_FRONTEND_URL || "",
  ]
    .map((item) => item.trim().replace(/\/$/, ""))
    .filter(Boolean);

  const normalizedOrigin = origin.trim().replace(/\/$/, "");
  if (envOrigins.includes(normalizedOrigin)) {
    return true;
  }

  // Capacitor / Ionic native app origins
  if (
    normalizedOrigin === "capacitor://localhost" ||
    normalizedOrigin === "ionic://localhost" ||
    normalizedOrigin === "http://localhost" ||
    normalizedOrigin === "https://localhost"
  ) {
    return true;
  }

  try {
    const parsed = new URL(normalizedOrigin);
    if (!["http:", "https:"].includes(parsed.protocol)) {
      return false;
    }

    const host = parsed.hostname;
    if (host === "localhost" || host === "127.0.0.1") {
      return true;
    }

    // Allow local LAN origins only outside strict production unless explicitly listed
    if (
      process.env.NODE_ENV !== "production" &&
      (host.startsWith("192.168.") || host.startsWith("10.") || /^172\.(1[6-9]|2\d|3[0-1])\./.test(host))
    ) {
      return true;
    }
  } catch {
    return false;
  }

  return false;
};

/**
 * Strong JWT Secret accessor (never falls back to a guessable static string)
 */
let ephemeralSecret = null;
export const getJwtSecret = () => {
  const configured = (process.env.JWT_SECRET || "").trim();
  if (configured && configured.length >= 16 && configured !== "your-jwt-secret" && configured !== "default_jwt_secret") {
    return configured;
  }

  if (!ephemeralSecret) {
    ephemeralSecret = crypto.randomBytes(64).toString("hex");
    console.warn(
      "[SECURITY WARNING] JWT_SECRET is missing or too weak. Generated an ephemeral process-only secret. Set a strong JWT_SECRET (32+ chars) in backend/.env!"
    );
  }
  return ephemeralSecret;
};

/**
 * Escapes special RegExp characters to prevent ReDoS attacks
 */
export const escapeRegex = (value = "") => String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Validates avatar / ID card URL or Data URI (blocks SVG XSS and javascript: URIs)
 */
export const isSafeImageValue = (value, maxLength = 7 * 1024 * 1024) => {
  if (value === "" || value === null || value === undefined) return true;
  if (typeof value !== "string") return false;
  if (value.length > maxLength) return false;

  const trimmed = value.trim();
  if (!trimmed) return true;

  // Allow safe bundled/relative asset paths emitted by Vite
  if (trimmed.startsWith("/") || trimmed.startsWith("assets/") || trimmed.startsWith("data:image/")) {
    if (trimmed.startsWith("data:image/")) {
      return /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(trimmed);
    }
    return !trimmed.toLowerCase().includes("javascript:");
  }

  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
};
