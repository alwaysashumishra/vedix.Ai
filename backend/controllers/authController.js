import crypto from "crypto";
import User from "../models/User.js";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import { OAuth2Client } from "google-auth-library";
import { getJwtSecret, isSafeImageValue } from "../middleware/security.js";
import { isAdminUserRecord } from "../middleware/authUser.js";

const MAX_FAILED_LOGIN_ATTEMPTS = 5;
const LOCK_DURATION_MS = 15 * 60 * 1000;
const DUMMY_BCRYPT_HASH = "$2b$12$C6UzMDM.H6dfI/f/IKcEeO7e4M5f6Q8kX9p5s2B5Q1mF7mQ5f3sO2";

const getGoogleClientId = () => process.env.GOOGLE_CLIENT_ID || process.env.VITE_GOOGLE_CLIENT_ID;

const createToken = (user) =>
  jwt.sign(
    {
      id: user._id.toString(),
      tokenVersion: user.tokenVersion ?? 0,
    },
    getJwtSecret(),
    {
      algorithm: "HS256",
      expiresIn: "7d",
      issuer: "vedix.ai",
      audience: "vedix.ai-client",
      jwtid: crypto.randomUUID(),
    }
  );

const isDbConnected = () => mongoose.connection.readyState === 1;

const handleDbDisconnected = (res) => {
  return res.status(503).json({
    success: false,
    message: "Service temporarily unavailable. Please try again in a moment.",
  });
};

export const sanitizeUserResponse = (user) => ({
  _id: user._id,
  username: user.username,
  name: user.name,
  surname: user.surname,
  dob: user.dob,
  email: user.email,
  profilePic: user.profilePic,
  plan: user.plan,
  credits: user.credits,
  isAdmin: isAdminUserRecord(user),
  studentVerificationStatus: user.studentVerificationStatus,
  studentCollegeName: user.studentCollegeName,
  studentIdCard: user.studentIdCard,
  studentRejectReason: user.studentRejectReason,
  proAccessUntil: user.proAccessUntil,
});

const validateStrongPassword = (password) => {
  if (typeof password !== "string" || password.length < 8 || password.length > 128) {
    return "Password must be between 8 and 128 characters long";
  }
  if (
    !/[A-Z]/.test(password) ||
    !/[0-9]/.test(password) ||
    !/[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?]/.test(password)
  ) {
    return "Password must contain at least 1 uppercase letter, 1 number, and 1 special character";
  }
  return null;
};

const isValidEmailFormat = (email) =>
  typeof email === "string" && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim()) && email.length <= 254;

const normalizeUsername = (value = "") =>
  String(value)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "")
    .slice(0, 18) || "user";

const buildUniqueUsername = async (seed) => {
  const base = normalizeUsername(seed);
  let candidate = base;
  let counter = 1;

  while (await User.findOne({ username: candidate })) {
    candidate = `${base}${counter}`;
    counter += 1;
  }

  return candidate;
};

export const registerUser = async (req, res) => {
  try {
    if (!isDbConnected()) {
      return handleDbDisconnected(res);
    }

    const { username, name, surname, dob, email, password, profilePic } = req.body;

    if (typeof username !== "string" || typeof email !== "string" || typeof password !== "string") {
      return res.status(400).json({
        success: false,
        message: "Username, Email, and Password are required",
      });
    }

    const cleanEmail = email.toLowerCase().trim();
    const cleanUsername = username.trim();

    if (!cleanUsername || cleanUsername.length < 2 || cleanUsername.length > 32) {
      return res.status(400).json({
        success: false,
        message: "Username must be between 2 and 32 characters",
      });
    }

    if (!isValidEmailFormat(cleanEmail)) {
      return res.status(400).json({
        success: false,
        message: "Please provide a valid email address",
      });
    }

    const passwordError = validateStrongPassword(password);
    if (passwordError) {
      return res.status(400).json({
        success: false,
        message: passwordError,
      });
    }

    if (!isSafeImageValue(profilePic)) {
      return res.status(400).json({
        success: false,
        message: "Invalid profile picture format or image is too large",
      });
    }

    const existingUser = await User.findOne({
      $or: [{ email: cleanEmail }, { username: cleanUsername }],
    });

    if (existingUser) {
      return res.status(409).json({
        success: false,
        message:
          existingUser.email === cleanEmail
            ? "An account with this email already exists"
            : "Username is already taken",
      });
    }

    const salt = await bcrypt.genSalt(12);
    const hashedPassword = await bcrypt.hash(password, salt);

    const newUser = await User.create({
      username: cleanUsername,
      name: typeof name === "string" ? name.trim().slice(0, 60) : "",
      surname: typeof surname === "string" ? surname.trim().slice(0, 60) : "",
      dob: typeof dob === "string" ? dob.trim().slice(0, 20) : "",
      email: cleanEmail,
      password: hashedPassword,
      profilePic: typeof profilePic === "string" ? profilePic.trim() : "",
      lastLoginAt: new Date(),
    });

    const token = createToken(newUser);

    return res.status(201).json({
      success: true,
      token,
      user: sanitizeUserResponse(newUser),
    });
  } catch (error) {
    console.error("Registration Error:", error?.message || error);
    return res.status(500).json({
      success: false,
      message: "Registration failed. Please try again.",
    });
  }
};

export const loginUser = async (req, res) => {
  try {
    if (!isDbConnected()) {
      return handleDbDisconnected(res);
    }

    const { email, password } = req.body;

    if (typeof email !== "string" || typeof password !== "string" || !email.trim() || !password) {
      return res.status(400).json({
        success: false,
        message: "Email and Password are required",
      });
    }

    const cleanEmail = email.toLowerCase().trim();
    const user = await User.findOne({ email: cleanEmail });

    // Constant-time dummy comparison when email does not exist to prevent user enumeration
    if (!user) {
      await bcrypt.compare(password, DUMMY_BCRYPT_HASH);
      return res.status(401).json({
        success: false,
        message: "Invalid email or password",
      });
    }

    if (user.isBlocked) {
      return res.status(403).json({
        success: false,
        message: "This account has been blocked by admin",
      });
    }

    if (user.lockUntil && user.lockUntil > new Date()) {
      const waitMins = Math.max(1, Math.ceil((user.lockUntil.getTime() - Date.now()) / 60000));
      return res.status(429).json({
        success: false,
        message: `Too many failed login attempts. Account locked for ${waitMins} minute(s).`,
      });
    }

    if (!user.password) {
      return res.status(400).json({
        success: false,
        message: "This account uses Google sign-in. Continue with Google.",
      });
    }

    const isMatch = await bcrypt.compare(password, user.password);

    if (!isMatch) {
      const nextAttempts = (user.failedLoginAttempts || 0) + 1;
      user.failedLoginAttempts = nextAttempts;
      if (nextAttempts >= MAX_FAILED_LOGIN_ATTEMPTS) {
        user.lockUntil = new Date(Date.now() + LOCK_DURATION_MS);
        user.failedLoginAttempts = 0;
      }
      await user.save();

      return res.status(401).json({
        success: false,
        message: "Invalid email or password",
      });
    }

    user.failedLoginAttempts = 0;
    user.lockUntil = null;
    user.lastLoginAt = new Date();
    await user.save();

    const token = createToken(user);

    return res.status(200).json({
      success: true,
      token,
      user: sanitizeUserResponse(user),
    });
  } catch (error) {
    console.error("Login Error:", error?.message || error);
    return res.status(500).json({
      success: false,
      message: "Authentication failed. Please try again.",
    });
  }
};

export const googleAuth = async (req, res) => {
  try {
    if (!isDbConnected()) {
      return handleDbDisconnected(res);
    }

    const { credential } = req.body;

    if (typeof credential !== "string" || !credential.trim()) {
      return res.status(400).json({
        success: false,
        message: "Google credential is required",
      });
    }

    const googleClientId = getGoogleClientId();

    if (!googleClientId) {
      return res.status(500).json({
        success: false,
        message: "Google auth is not configured on the server",
      });
    }

    const googleClient = new OAuth2Client(googleClientId);
    const ticket = await googleClient.verifyIdToken({
      idToken: credential,
      audience: googleClientId,
    });

    const payload = ticket.getPayload();

    if (!payload?.email || payload.email_verified === false) {
      return res.status(400).json({
        success: false,
        message: "Unable to verify Google account email",
      });
    }

    const cleanEmail = payload.email.toLowerCase().trim();
    let user = await User.findOne({ email: cleanEmail });

    if (!user) {
      const fullName = payload.name?.trim() || cleanEmail.split("@")[0];
      const [firstName = fullName, ...rest] = fullName.split(" ");
      const surname = payload.family_name || rest.join(" ");

      user = await User.create({
        username: await buildUniqueUsername(cleanEmail.split("@")[0]),
        name: payload.given_name || firstName,
        surname,
        dob: "",
        email: cleanEmail,
        profilePic: payload.picture || "",
        googleId: payload.sub,
        lastLoginAt: new Date(),
      });
    } else {
      if (user.isBlocked) {
        return res.status(403).json({
          success: false,
          message: "This account has been blocked by admin",
        });
      }
      user.googleId = user.googleId || payload.sub;
      user.profilePic = user.profilePic || payload.picture || "";
      user.name = user.name || payload.given_name || "";
      user.surname = user.surname || payload.family_name || "";
      user.lastLoginAt = new Date();
      await user.save();
    }

    const token = createToken(user);

    return res.status(200).json({
      success: true,
      token,
      user: sanitizeUserResponse(user),
    });
  } catch (error) {
    console.error("Google Auth Error:", error?.message || error);
    return res.status(401).json({
      success: false,
      message: "Google sign-in failed. Please try again.",
    });
  }
};

export const getMe = async (req, res) => {
  return res.status(200).json({
    success: true,
    user: sanitizeUserResponse(req.user),
  });
};

export const logoutAllSessions = async (req, res) => {
  try {
    if (!isDbConnected()) {
      return handleDbDisconnected(res);
    }

    req.user.tokenVersion = (req.user.tokenVersion || 0) + 1;
    await req.user.save();

    return res.status(200).json({
      success: true,
      message: "Signed out from all devices successfully.",
    });
  } catch (error) {
    console.error("Logout All Error:", error?.message || error);
    return res.status(500).json({
      success: false,
      message: "Unable to revoke sessions.",
    });
  }
};

export const changePassword = async (req, res) => {
  try {
    if (!isDbConnected()) {
      return handleDbDisconnected(res);
    }

    const { currentPassword, newPassword } = req.body;

    if (typeof currentPassword !== "string" || typeof newPassword !== "string") {
      return res.status(400).json({
        success: false,
        message: "Current password and new password are required.",
      });
    }

    const passwordError = validateStrongPassword(newPassword);
    if (passwordError) {
      return res.status(400).json({
        success: false,
        message: passwordError,
      });
    }

    const user = await User.findById(req.user._id);
    if (!user || !user.password) {
      return res.status(400).json({
        success: false,
        message: "Password change is unavailable for this account.",
      });
    }

    const isMatch = await bcrypt.compare(currentPassword, user.password);
    if (!isMatch) {
      return res.status(401).json({
        success: false,
        message: "Current password is incorrect.",
      });
    }

    const salt = await bcrypt.genSalt(12);
    user.password = await bcrypt.hash(newPassword, salt);
    user.tokenVersion = (user.tokenVersion || 0) + 1;
    await user.save();

    const freshToken = createToken(user);

    return res.status(200).json({
      success: true,
      message: "Password updated securely. Other sessions have been signed out.",
      token: freshToken,
    });
  } catch (error) {
    console.error("Change Password Error:", error?.message || error);
    return res.status(500).json({
      success: false,
      message: "Failed to change password.",
    });
  }
};

/**
 * Hardened Reset Password:
 * Prevents unauthenticated account takeover!
 * Requires EITHER valid currentPassword OR a valid server-issued resetCode OTP.
 */
export const resetPassword = async (req, res) => {
  try {
    if (!isDbConnected()) {
      return handleDbDisconnected(res);
    }

    const { email, currentPassword, resetCode, newPassword } = req.body;

    if (typeof email !== "string" || typeof newPassword !== "string" || !email.trim()) {
      return res.status(400).json({
        success: false,
        message: "Email and New Password are required",
      });
    }

    const passwordError = validateStrongPassword(newPassword);
    if (passwordError) {
      return res.status(400).json({
        success: false,
        message: passwordError,
      });
    }

    const cleanEmail = email.toLowerCase().trim();
    const user = await User.findOne({ email: cleanEmail });

    if (!user) {
      return res.status(400).json({
        success: false,
        message: "Unable to verify password reset request.",
      });
    }

    if (user.isBlocked) {
      return res.status(403).json({
        success: false,
        message: "This account has been blocked by admin",
      });
    }

    if (!user.password && user.googleId) {
      return res.status(400).json({
        success: false,
        message: "This account uses Google sign-in. Password cannot be reset.",
      });
    }

    let authorized = false;

    // Path 1: User proved identity with their current password
    if (typeof currentPassword === "string" && currentPassword.length > 0 && user.password) {
      const matches = await bcrypt.compare(currentPassword, user.password);
      if (!matches) {
        return res.status(401).json({
          success: false,
          message: "Current password is incorrect.",
        });
      }
      authorized = true;
    }

    // Path 2: User proved identity with a valid hashed OTP issued by the server
    if (!authorized && typeof resetCode === "string" && resetCode.trim()) {
      if (!user.resetOtpHash || !user.resetOtpExpires || user.resetOtpExpires < new Date()) {
        return res.status(400).json({
          success: false,
          message: "Reset verification code is missing or expired.",
        });
      }
      if ((user.resetOtpAttempts || 0) >= 5) {
        return res.status(429).json({
          success: false,
          message: "Too many invalid verification attempts. Please request a new reset.",
        });
      }

      const providedHash = crypto.createHash("sha256").update(resetCode.trim()).digest("hex");
      const a = Buffer.from(providedHash, "hex");
      const b = Buffer.from(user.resetOtpHash, "hex");
      const codeMatches = a.length === b.length && crypto.timingSafeEqual(a, b);

      if (!codeMatches) {
        user.resetOtpAttempts = (user.resetOtpAttempts || 0) + 1;
        await user.save();
        return res.status(401).json({
          success: false,
          message: "Invalid reset verification code.",
        });
      }
      authorized = true;
    }

    if (!authorized) {
      return res.status(403).json({
        success: false,
        message:
          "Verification required: enter your current password or a valid verification code to change your password.",
      });
    }

    const salt = await bcrypt.genSalt(12);
    user.password = await bcrypt.hash(newPassword, salt);
    user.tokenVersion = (user.tokenVersion || 0) + 1;
    user.failedLoginAttempts = 0;
    user.lockUntil = null;
    user.resetOtpHash = null;
    user.resetOtpExpires = null;
    user.resetOtpAttempts = 0;
    await user.save();

    return res.status(200).json({
      success: true,
      message: "Password updated successfully. You can now log in with your new password.",
    });
  } catch (error) {
    console.error("Reset Password Error:", error?.message || error);
    return res.status(500).json({
      success: false,
      message: "Failed to reset password. Please try again.",
    });
  }
};

export const updateProfile = async (req, res) => {
  try {
    if (!isDbConnected()) {
      return handleDbDisconnected(res);
    }

    // Authenticated user comes ONLY from verified JWT (prevents IDOR!)
    const user = req.user;
    const { username, name, surname, dob, profilePic } = req.body;

    if (typeof username === "string" && username.trim() && username.trim() !== user.username) {
      const cleanUsername = username.trim();
      if (cleanUsername.length < 2 || cleanUsername.length > 32) {
        return res.status(400).json({
          success: false,
          message: "Username must be between 2 and 32 characters",
        });
      }

      const existingUser = await User.findOne({ username: cleanUsername });
      if (existingUser && existingUser._id.toString() !== user._id.toString()) {
        return res.status(400).json({
          success: false,
          message: "Username is already taken by another user",
        });
      }

      user.username = cleanUsername;
    }

    if (profilePic !== undefined && !isSafeImageValue(profilePic)) {
      return res.status(400).json({
        success: false,
        message: "Invalid profile image format or size",
      });
    }

    if (typeof name === "string") user.name = name.trim().slice(0, 60);
    if (typeof surname === "string") user.surname = surname.trim().slice(0, 60);
    if (typeof dob === "string") user.dob = dob.trim().slice(0, 20);
    if (typeof profilePic === "string") user.profilePic = profilePic.trim();

    await user.save();

    return res.status(200).json({
      success: true,
      message: "Profile updated successfully",
      user: sanitizeUserResponse(user),
    });
  } catch (error) {
    console.error("Update Profile Error:", error?.message || error);
    return res.status(500).json({
      success: false,
      message: "Failed to update profile",
    });
  }
};

export const submitStudentVerification = async (req, res) => {
  try {
    if (!isDbConnected()) {
      return handleDbDisconnected(res);
    }

    // Authenticated user comes ONLY from verified JWT (prevents IDOR!)
    const user = req.user;
    const { collegeName, studentIdCard } = req.body;

    if (typeof collegeName !== "string" || !collegeName.trim() || typeof studentIdCard !== "string" || !studentIdCard) {
      return res.status(400).json({
        success: false,
        message: "College Name and Student ID Card image are required.",
      });
    }

    if (!isSafeImageValue(studentIdCard)) {
      return res.status(400).json({
        success: false,
        message: "Invalid Student ID Card image format or file too large.",
      });
    }

    user.studentVerificationStatus = "pending";
    user.studentCollegeName = collegeName.trim().slice(0, 150);
    user.studentIdCard = studentIdCard;
    user.studentRequestDate = new Date();
    user.studentRejectReason = "";

    await user.save();

    return res.status(200).json({
      success: true,
      message: "Student verification request submitted successfully! Pending admin approval.",
      user: sanitizeUserResponse(user),
    });
  } catch (error) {
    console.error("Student Verification Error:", error?.message || error);
    return res.status(500).json({
      success: false,
      message: "Failed to submit student verification request",
    });
  }
};
