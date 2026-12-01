import express from "express";
import {
  registerUser,
  loginUser,
  googleAuth,
  resetPassword,
  changePassword,
  updateProfile,
  submitStudentVerification,
  getMe,
  logoutAllSessions,
} from "../controllers/authController.js";
import { authUser } from "../middleware/authUser.js";
import { rateLimiter } from "../middleware/rateLimiter.js";

const router = express.Router();

// Strict brute-force rate limiter for sensitive credential endpoints (20 attempts per 15 mins per IP)
const strictAuthLimiter = rateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 20,
  message: "Too many authentication attempts. Please wait 15 minutes and try again.",
});

router.post("/register", strictAuthLimiter, registerUser);
router.post("/login", strictAuthLimiter, loginUser);
router.post("/google", strictAuthLimiter, googleAuth);
router.post("/reset-password", strictAuthLimiter, resetPassword);

// Protected authenticated routes (JWT verified + tokenVersion checked)
router.get("/me", authUser, getMe);
router.post("/logout-all", authUser, logoutAllSessions);
router.post("/change-password", authUser, changePassword);
router.put("/update-profile", authUser, updateProfile);
router.post("/verify-student", authUser, submitStudentVerification);

export default router;
