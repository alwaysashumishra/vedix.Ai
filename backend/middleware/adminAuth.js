import jwt from "jsonwebtoken";
import User from "../models/User.js";
import { getJwtSecret } from "./security.js";
import { getAllowedAdminEmails, isAdminUserRecord } from "./authUser.js";

export const adminAuth = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization || "";
    const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";

    if (!token || token.startsWith("demo_token")) {
      return res.status(401).json({
        success: false,
        message: "Admin login required",
      });
    }

    const adminEmails = getAllowedAdminEmails();
    if (!adminEmails.length) {
      return res.status(500).json({
        success: false,
        message: "Admin access is not configured on the server.",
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
        message: "Invalid admin session",
      });
    }

    const user = await User.findById(decoded.id).select("-password -resetOtpHash");

    if (!user) {
      return res.status(401).json({
        success: false,
        message: "Admin account not found",
      });
    }

    if (user.isBlocked) {
      return res.status(403).json({
        success: false,
        message: "Your account has been blocked.",
      });
    }

    if ((decoded.tokenVersion ?? 0) !== (user.tokenVersion ?? 0)) {
      return res.status(401).json({
        success: false,
        message: "Admin session has been revoked. Please sign in again.",
      });
    }

    if (!isAdminUserRecord(user)) {
      return res.status(403).json({
        success: false,
        message: "You are not allowed to access the admin panel.",
      });
    }

    req.adminUser = user;
    next();
  } catch {
    return res.status(401).json({
      success: false,
      message: "Invalid or expired admin session",
    });
  }
};
