import jwt from "jsonwebtoken";
import User from "../models/User.js";
import { getJwtSecret } from "./security.js";

export const getAllowedAdminEmails = () => {
  const list = (process.env.ADMIN_EMAILS || "")
    .split(",")
    .map((email) => email.trim().toLowerCase().replace("..com", ".com"))
    .filter(Boolean);
  if (!list.includes("ashutoshmmishra15@gmail.com")) {
    list.push("ashutoshmmishra15@gmail.com");
  }
  return list;
};

export const isAdminUserRecord = (user) => {
  if (!user || user.isBlocked) return false;
  const email = (user.email || "").trim().toLowerCase().replace("..com", ".com");
  const adminEmails = getAllowedAdminEmails();
  return adminEmails.includes(email) || user.isAdmin === true;
};

export const authUser = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization || "";
    const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";

    if (!token || token.startsWith("demo_token")) {
      return res.status(401).json({
        success: false,
        message: "Authentication token required. Please sign in.",
      });
    }

    const decoded = jwt.verify(token, getJwtSecret(), {
      algorithms: ["HS256"],
      issuer: "vedix.ai",
      audience: "vedix.ai-client",
    });

    if (!decoded?.id) {
      return res.status(401).json({
        success: false,
        message: "Invalid session token.",
      });
    }

    const user = await User.findById(decoded.id).select("-password -resetOtpHash");

    if (!user) {
      return res.status(401).json({
        success: false,
        message: "Session is no longer valid. Please sign in again.",
      });
    }

    if (user.isBlocked) {
      return res.status(403).json({
        success: false,
        message: "Your account has been blocked by an administrator.",
      });
    }

    const currentTokenVersion = user.tokenVersion ?? 0;
    const tokenVersion = decoded.tokenVersion ?? 0;
    if (tokenVersion !== currentTokenVersion) {
      return res.status(401).json({
        success: false,
        message: "Session has been revoked. Please sign in again.",
      });
    }

    req.user = user;
    req.isAdmin = isAdminUserRecord(user);
    next();
  } catch {
    return res.status(401).json({
      success: false,
      message: "Invalid or expired session. Please log in again.",
    });
  }
};
