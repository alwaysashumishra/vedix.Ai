import mongoose from "mongoose";
import Payment from "../models/Payment.js";
import User from "../models/User.js";
import AdminConfig from "../models/AdminConfig.js";

const getAuthoritativePlanAmount = async (plan) => {
  try {
    const cfg = await AdminConfig.findOne({ key: "site-settings" });
    const value = cfg?.value || {};
    if (plan === "Pro") return Number(value.proPlanPrice) || 199;
    if (plan === "Premium") return Number(value.premiumPlanPrice) || 499;
  } catch {
    // Fallback to safe server defaults
  }
  return plan === "Pro" ? 199 : 499;
};

// User submits QR payment details
export const submitQRPayment = async (req, res) => {
  try {
    const { plan, transactionId, note } = req.body;
    const user = req.user;

    if (typeof plan !== "string" || !["Pro", "Premium"].includes(plan)) {
      return res.status(400).json({
        success: false,
        message: "Invalid plan selected. Choose Pro or Premium.",
      });
    }

    if (typeof transactionId !== "string" || transactionId.trim().length < 6 || transactionId.trim().length > 64) {
      return res.status(400).json({
        success: false,
        message: "Please enter a valid UPI Transaction ID / UTR reference (6 to 64 characters).",
      });
    }

    const cleanTxId = transactionId.trim();
    if (!/^[A-Za-z0-9._-]+$/.test(cleanTxId)) {
      return res.status(400).json({
        success: false,
        message: "Transaction ID may only contain letters, numbers, dots, underscores, or hyphens.",
      });
    }

    // Check if duplicate transaction ID already submitted
    const existing = await Payment.findOne({ transactionId: cleanTxId });
    if (existing) {
      return res.status(409).json({
        success: false,
        message: "This transaction ID has already been submitted.",
      });
    }

    // Authoritatively derive plan price on server (never trust client-submitted amount!)
    const serverAmount = await getAuthoritativePlanAmount(plan);

    const payment = await Payment.create({
      userId: user._id,
      username: user.username,
      userEmail: user.email,
      plan,
      amount: serverAmount,
      paymentMethod: "UPI_QR",
      transactionId: cleanTxId,
      note: typeof note === "string" ? note.trim().slice(0, 300) : "",
      status: "pending",
    });

    return res.status(201).json({
      success: true,
      message: "Payment request submitted successfully! Pending verification by admin.",
      payment,
    });
  } catch (error) {
    console.error("Submit Payment Error:", error?.message || error);
    return res.status(500).json({
      success: false,
      message: "Failed to submit payment request.",
    });
  }
};

// Logged-in user fetches their payment history
export const getUserPayments = async (req, res) => {
  try {
    const user = req.user;
    const payments = await Payment.find({ userId: user._id }).sort({ createdAt: -1 }).limit(50);

    return res.status(200).json({
      success: true,
      payments,
    });
  } catch (error) {
    console.error("Get User Payments Error:", error?.message || error);
    return res.status(500).json({
      success: false,
      message: "Failed to fetch payment history.",
    });
  }
};

// Admin fetches all payment requests
export const getAdminPayments = async (req, res) => {
  try {
    const { status } = req.query;
    const query =
      typeof status === "string" && ["pending", "approved", "rejected"].includes(status)
        ? { status }
        : {};

    const payments = await Payment.find(query).sort({ createdAt: -1 }).limit(100);

    return res.status(200).json({
      success: true,
      payments,
    });
  } catch (error) {
    console.error("Get Admin Payments Error:", error?.message || error);
    return res.status(500).json({
      success: false,
      message: "Failed to load payment requests.",
    });
  }
};

// Admin updates payment status (Approve / Reject)
export const updatePaymentStatus = async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid payment ID.",
      });
    }

    const { status, adminNote } = req.body;

    if (typeof status !== "string" || !["approved", "rejected", "pending"].includes(status)) {
      return res.status(400).json({
        success: false,
        message: "Invalid status value.",
      });
    }

    const payment = await Payment.findById(id);
    if (!payment) {
      return res.status(404).json({
        success: false,
        message: "Payment request not found.",
      });
    }

    payment.status = status;
    if (typeof adminNote === "string") {
      payment.adminNote = adminNote.trim().slice(0, 300);
    }

    await payment.save();

    // If approved, automatically update user's plan in User model!
    if (status === "approved") {
      await User.findByIdAndUpdate(payment.userId, { plan: payment.plan });
    }

    return res.status(200).json({
      success: true,
      message:
        `Payment request marked as ${status}.` +
        (status === "approved" ? ` User upgraded to ${payment.plan} plan.` : ""),
      payment,
    });
  } catch (error) {
    console.error("Update Payment Status Error:", error?.message || error);
    return res.status(500).json({
      success: false,
      message: "Failed to update payment status.",
    });
  }
};
