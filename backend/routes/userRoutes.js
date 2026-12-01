import express from "express";
import mongoose from "mongoose";
import User from "../models/User.js";
import { authUser } from "../middleware/authUser.js";
import { isSafeImageValue } from "../middleware/security.js";
import { sanitizeUserResponse } from "../controllers/authController.js";

const router = express.Router();

router.put("/update-profile/:id", authUser, async (req, res) => {
  try {
    const targetId = req.params.id;
    if (!mongoose.Types.ObjectId.isValid(targetId)) {
      return res.status(400).json({ success: false, message: "Invalid user ID" });
    }

    // Strict ownership check (prevents IDOR)
    if (targetId !== req.user._id.toString()) {
      return res.status(403).json({
        success: false,
        message: "You are not authorized to modify another user's profile.",
      });
    }

    const { profilePic } = req.body;
    if (!isSafeImageValue(profilePic)) {
      return res.status(400).json({
        success: false,
        message: "Invalid profile image format or size.",
      });
    }

    const updatedUser = await User.findByIdAndUpdate(
      req.user._id,
      { profilePic: typeof profilePic === "string" ? profilePic.trim() : "" },
      { returnDocument: "after" }
    ).select("-password -resetOtpHash");

    return res.status(200).json({
      success: true,
      user: sanitizeUserResponse(updatedUser),
    });
  } catch {
    return res.status(500).json({
      success: false,
      message: "Failed to update profile picture.",
    });
  }
});

export default router;
