import AdminConfig from "../models/AdminConfig.js";
import UsageEvent from "../models/UsageEvent.js";
import User from "../models/User.js";
import mongoose from "mongoose";
import os from "os";
import { clearCache } from "../middleware/cache.js";
import { escapeRegex } from "../middleware/security.js";

const CONFIG_KEY = "site-settings";

const defaultConfig = {
  // Announcement & Maintenance
  siteNotice: "Welcome to Vedix.Ai - NextGen AI Engine!",
  noticeType: "info", // "info" | "warning" | "success" | "promo"
  maintenanceMode: false,
  maintenanceMessage: "Vedix.AI is currently undergoing scheduled backend maintenance. We'll be back shortly!",

  // AI Core & Persona Settings
  aiSystemPrompt: "You are Vedix.AI, a highly intelligent, precise, helpful AI assistant built by Vedix Systems.",
  defaultAiStyle: "balanced", // "balanced" | "concise" | "creative" | "code"
  maxResponseTokens: 2048,
  temperature: 0.7,
  enableVoiceInput: true,
  enableVoicePlayback: true,
  enableVisionUploads: true,

  // Feature CTA Headlines
  exploreHeadline: "Explore current news by category",
  resumeCta: "Analyze resume professionally using AI",
  researchCta: "Analyze research papers and summarize concepts",

  // Application Module Toggles
  moduleSettings: {
    resumeAi: true,
    researchAi: true,
    liveNews: true,
    cricketScorecard: true,
    studyGroups: true,
    notesManager: true,
    festivalCalendar: true,
    pdfExport: true,
    mobileQrDownload: true,
  },

  // Credits & Subscription Pricing Engine
  defaultSignupCredits: 25,
  freeDailyLimit: 5,
  proPlanPrice: 199,
  proPlanCredits: 500,
  premiumPlanPrice: 499,
  premiumPlanCredits: 2000,
};

const startOfDay = (date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());

const getDateKey = (date) => date.toISOString().slice(0, 10);

const getConfigDocument = async () => {
  const config = await AdminConfig.findOneAndUpdate(
    { key: CONFIG_KEY },
    { $setOnInsert: { value: defaultConfig } },
    { returnDocument: "after", upsert: true }
  );

  return {
    ...defaultConfig,
    ...(config.value || {}),
    updatedAt: config.updatedAt,
    updatedBy: config.updatedBy,
  };
};

export const getAdminSummary = async (_req, res) => {
  try {
    const now = new Date();
    const today = startOfDay(now);
    const fifteenMinsAgo = new Date(Date.now() - 15 * 60 * 1000);
    const sevenDaysAgo = new Date(today);
    sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 6);

    const [
      totalUsers,
      newUsersToday,
      totalEvents,
      todayEvents,
      uniqueActiveIpsToday,
      onlineUsers15m,
      freeUsersCount,
      proUsersCount,
      premiumUsersCount,
      blockedUsersCount,
      adminUsersCount,
    ] = await Promise.all([
      User.countDocuments(),
      User.countDocuments({ createdAt: { $gte: today } }),
      UsageEvent.countDocuments(),
      UsageEvent.countDocuments({ createdAt: { $gte: today } }),
      UsageEvent.distinct("ip", { createdAt: { $gte: today } }),
      UsageEvent.distinct("ip", { createdAt: { $gte: fifteenMinsAgo } }),
      User.countDocuments({ plan: "Free" }),
      User.countDocuments({ plan: "Pro" }),
      User.countDocuments({ plan: "Premium" }),
      User.countDocuments({ isBlocked: true }),
      User.countDocuments({ $or: [{ email: "ashutoshmmishra15@gmail.com" }, { isAdmin: true }] }),
    ]);

    // 7-day Request Usage Trend
    const usageAggregate = await UsageEvent.aggregate([
      { $match: { createdAt: { $gte: sevenDaysAgo } } },
      {
        $group: {
          _id: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt" } },
          count: { $sum: 1 },
        },
      },
      { $sort: { _id: 1 } },
    ]);

    const usageMap = new Map(usageAggregate.map((item) => [item._id, item.count]));
    const usageLast7Days = Array.from({ length: 7 }, (_, index) => {
      const date = new Date(sevenDaysAgo);
      date.setDate(sevenDaysAgo.getDate() + index);
      const key = getDateKey(date);
      return {
        date: key,
        count: usageMap.get(key) || 0,
      };
    });

    // 7-day User Registrations Trend
    const userRegAggregate = await User.aggregate([
      { $match: { createdAt: { $gte: sevenDaysAgo } } },
      {
        $group: {
          _id: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt" } },
          count: { $sum: 1 },
        },
      },
      { $sort: { _id: 1 } },
    ]);

    const userRegMap = new Map(userRegAggregate.map((item) => [item._id, item.count]));
    const registrationsLast7Days = Array.from({ length: 7 }, (_, index) => {
      const date = new Date(sevenDaysAgo);
      date.setDate(sevenDaysAgo.getDate() + index);
      const key = getDateKey(date);
      return {
        date: key,
        count: userRegMap.get(key) || 0,
      };
    });

    const recentEvents = await UsageEvent.find()
      .sort({ createdAt: -1 })
      .limit(30)
      .select("type path method statusCode ip durationMs createdAt");

    const topPaths = await UsageEvent.aggregate([
      { $match: { createdAt: { $gte: sevenDaysAgo } } },
      { $group: { _id: "$path", count: { $sum: 1 } } },
      { $sort: { count: -1 } },
      { $limit: 6 },
    ]);

    res.json({
      success: true,
      summary: {
        totalUsers,
        newUsersToday,
        activeToday: uniqueActiveIpsToday.length,
        onlineNow: onlineUsers15m.length || Math.min(totalUsers, Math.max(1, uniqueActiveIpsToday.length)),
        todayEvents,
        totalEvents,
        blockedUsers: blockedUsersCount,
        adminUsersCount,
        planBreakdown: {
          free: freeUsersCount,
          pro: proUsersCount,
          premium: premiumUsersCount,
        },
      },
      usageLast7Days,
      registrationsLast7Days,
      topPaths: topPaths.map((item) => ({ path: item._id, count: item.count })),
      recentEvents,
    });
  } catch (error) {
    console.log(error);
    res.status(500).json({ success: false, message: "Unable to load admin summary" });
  }
};

export const getAdminUsers = async (req, res) => {
  try {
    const { plan, status, search, limit = 100 } = req.query;

    const query = {};

    if (plan && ["Free", "Pro", "Premium"].includes(plan)) {
      query.plan = plan;
    }

    if (status === "blocked") {
      query.isBlocked = true;
    } else if (status === "active") {
      query.isBlocked = false;
    }

    const safeLimit = Math.min(100, Math.max(1, parseInt(limit, 10) || 50));

    if (typeof search === "string" && search.trim()) {
      const searchRegex = new RegExp(escapeRegex(search.trim().slice(0, 64)), "i");
      query.$or = [
        { username: searchRegex },
        { email: searchRegex },
        { name: searchRegex },
        { surname: searchRegex },
      ];
    }

    const users = await User.find(query)
      .sort({ createdAt: -1 })
      .limit(safeLimit)
      .select("username name surname email profilePic plan credits isBlocked isAdmin lastAdminNote createdAt updatedAt");

    res.json({ success: true, count: users.length, users });
  } catch (error) {
    console.log(error);
    res.status(500).json({ success: false, message: "Unable to load users" });
  }
};

export const deleteAdminUser = async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ success: false, message: "Invalid user ID" });
    }

    if (req.params.id === req.adminUser?._id?.toString()) {
      return res.status(400).json({ success: false, message: "You cannot delete your own admin account." });
    }

    const user = await User.findByIdAndDelete(req.params.id);
    if (!user) {
      return res.status(404).json({ success: false, message: "User not found" });
    }

    res.json({ success: true, message: `User ${user.username} deleted permanently.` });
  } catch (error) {
    console.log(error);
    res.status(500).json({ success: false, message: "Failed to delete user account" });
  }
};

export const getAdminConfig = async (_req, res) => {
  try {
    const config = await getConfigDocument();
    res.json({ success: true, config });
  } catch (error) {
    console.log(error);
    res.status(500).json({ success: false, message: "Unable to load settings" });
  }
};

export const updateAdminConfig = async (req, res) => {
  try {
    const allowedFields = Object.keys(defaultConfig);
    const nextValue = allowedFields.reduce((acc, field) => {
      if (Object.prototype.hasOwnProperty.call(req.body, field)) {
        acc[field] = req.body[field];
      }
      return acc;
    }, {});

    const existing = await getConfigDocument();
    const mergedValue = {
      ...defaultConfig,
      ...existing,
      ...nextValue,
    };

    delete mergedValue.updatedAt;
    delete mergedValue.updatedBy;

    const config = await AdminConfig.findOneAndUpdate(
      { key: CONFIG_KEY },
      {
        value: mergedValue,
        updatedBy: req.adminUser?.email || "admin",
      },
      { returnDocument: "after", upsert: true }
    );

    res.json({
      success: true,
      config: {
        ...defaultConfig,
        ...(config.value || {}),
        updatedAt: config.updatedAt,
        updatedBy: config.updatedBy,
      },
    });
  } catch (error) {
    console.log(error);
    res.status(500).json({ success: false, message: "Unable to update settings" });
  }
};

export const getPublicConfig = async (_req, res) => {
  try {
    const config = await getConfigDocument();
    const safePublicConfig = {
      siteNotice: config.siteNotice,
      noticeType: config.noticeType,
      maintenanceMode: config.maintenanceMode,
      maintenanceMessage: config.maintenanceMessage,
      enableVoiceInput: config.enableVoiceInput,
      enableVoicePlayback: config.enableVoicePlayback,
      enableVisionUploads: config.enableVisionUploads,
      exploreHeadline: config.exploreHeadline,
      resumeCta: config.resumeCta,
      researchCta: config.researchCta,
      moduleSettings: config.moduleSettings,
      defaultSignupCredits: config.defaultSignupCredits,
      freeDailyLimit: config.freeDailyLimit,
      proPlanPrice: config.proPlanPrice,
      proPlanCredits: config.proPlanCredits,
      premiumPlanPrice: config.premiumPlanPrice,
      premiumPlanCredits: config.premiumPlanCredits,
      upiId: config.upiId,
      payeeName: config.payeeName,
    };
    res.json({
      success: true,
      config: safePublicConfig,
    });
  } catch {
    res.status(500).json({ success: false, message: "Unable to load public settings" });
  }
};

export const updateAdminUser = async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ success: false, message: "Invalid user ID" });
    }

    const isSelf = req.params.id === req.adminUser?._id?.toString();
    const allowedPlans = ["Free", "Pro", "Premium"];
    const updates = {};
    const inc = {};

    if (Object.prototype.hasOwnProperty.call(req.body, "plan")) {
      if (!allowedPlans.includes(req.body.plan)) {
        return res.status(400).json({ success: false, message: "Invalid plan selected" });
      }
      updates.plan = req.body.plan;
    }

    if (Object.prototype.hasOwnProperty.call(req.body, "credits")) {
      updates.credits = Math.max(0, Number(req.body.credits) || 0);
    }

    if (Object.prototype.hasOwnProperty.call(req.body, "isBlocked")) {
      if (isSelf && Boolean(req.body.isBlocked)) {
        return res.status(400).json({ success: false, message: "You cannot block your own admin account." });
      }
      updates.isBlocked = Boolean(req.body.isBlocked);
      if (updates.isBlocked) {
        inc.tokenVersion = 1;
      }
    }

    if (Object.prototype.hasOwnProperty.call(req.body, "isAdmin")) {
      if (isSelf && !Boolean(req.body.isAdmin)) {
        return res.status(400).json({ success: false, message: "You cannot remove your own admin role." });
      }
      updates.isAdmin = Boolean(req.body.isAdmin);
    }

    if (Object.prototype.hasOwnProperty.call(req.body, "lastAdminNote")) {
      updates.lastAdminNote = String(req.body.lastAdminNote || "").slice(0, 280);
    }

    const updateDoc = Object.keys(inc).length ? { $set: updates, $inc: inc } : { $set: updates };

    const user = await User.findByIdAndUpdate(req.params.id, updateDoc, {
      returnDocument: "after",
      runValidators: true,
    }).select("username name surname email profilePic plan credits isBlocked isAdmin lastAdminNote createdAt updatedAt");

    if (!user) {
      return res.status(404).json({ success: false, message: "User not found" });
    }

    res.json({ success: true, user });
  } catch (error) {
    console.log(error);
    res.status(500).json({ success: false, message: "Unable to update user" });
  }
};

// Server Operations & Health Diagnostics
export const getServerStatus = async (_req, res) => {
  try {
    const memory = process.memoryUsage();
    const systemMemory = {
      freeMB: (os.freemem() / (1024 * 1024)).toFixed(1),
      totalMB: (os.totalmem() / (1024 * 1024)).toFixed(1),
    };

    const mongoState = mongoose.connection.readyState;
    const mongoStateMap = {
      0: "Disconnected",
      1: "Connected ✅",
      2: "Connecting...",
      3: "Disconnecting...",
    };

    res.json({
      success: true,
      server: {
        pid: process.pid,
        nodeVersion: process.version,
        platform: process.platform,
        arch: process.arch,
        uptimeSeconds: Math.floor(process.uptime()),
        memory: {
          rssMB: (memory.rss / (1024 * 1024)).toFixed(1),
          heapUsedMB: (memory.heapUsed / (1024 * 1024)).toFixed(1),
          heapTotalMB: (memory.heapTotal / (1024 * 1024)).toFixed(1),
        },
        systemMemory,
        databaseStatus: mongoStateMap[mongoState] || "Unknown",
        cpuCores: os.cpus().length,
      },
    });
  } catch (error) {
    console.log(error);
    res.status(500).json({ success: false, message: "Unable to load server status" });
  }
};

export const clearServerCache = async (_req, res) => {
  try {
    clearCache();
    res.json({ success: true, message: "In-memory RAM cache cleared successfully! ✨" });
  } catch (error) {
    console.log(error);
    res.status(500).json({ success: false, message: "Failed to clear RAM cache" });
  }
};

export const restartServer = async (req, res) => {
  try {
    res.json({
      success: true,
      message: "Server restart initiated. Process manager will reload workers in 1 second.",
    });

    setTimeout(() => {
      console.log(`[ADMIN ACTION] Controlled server restart triggered by ${req.adminUser?.email || "Admin"}`);
      process.exit(0);
    }, 1000);
  } catch (error) {
    console.log(error);
    res.status(500).json({ success: false, message: "Failed to restart server" });
  }
};

export const getStudentRequests = async (req, res) => {
  try {
    const { status = "all" } = req.query;
    const query = {};
    if (status !== "all") {
      query.studentVerificationStatus = status;
    } else {
      query.studentVerificationStatus = { $in: ["pending", "approved", "rejected"] };
    }

    const requests = await User.find(query)
      .sort({ studentRequestDate: -1, createdAt: -1 })
      .select("username name surname email profilePic plan studentVerificationStatus studentCollegeName studentIdCard studentRequestDate studentRejectReason proAccessUntil");

    res.json({ success: true, count: requests.length, requests });
  } catch (error) {
    console.error("Get Student Requests Error:", error);
    res.status(500).json({ success: false, message: "Unable to load student verification requests" });
  }
};

export const reviewStudentRequest = async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: "Invalid user ID" });
    }
    const { action, rejectReason } = req.body;

    if (!["approve", "reject"].includes(action)) {
      return res.status(400).json({ success: false, message: "Invalid action type" });
    }

    const user = await User.findById(id);
    if (!user) {
      return res.status(404).json({ success: false, message: "User not found" });
    }

    if (action === "approve") {
      user.studentVerificationStatus = "approved";
      user.plan = "Pro";
      user.credits = Math.max(user.credits || 0, 500);
      const oneYearFromNow = new Date();
      oneYearFromNow.setFullYear(oneYearFromNow.getFullYear() + 1);
      user.proAccessUntil = oneYearFromNow;
      user.studentRejectReason = "";
    } else {
      user.studentVerificationStatus = "rejected";
      user.studentRejectReason = rejectReason || "ID Card could not be verified";
    }

    await user.save();

    res.json({
      success: true,
      message: action === "approve" ? `Approved! Granted 1 Year Pro Access to ${user.username}` : `Rejected request for ${user.username}`,
      user: {
        _id: user._id,
        username: user.username,
        email: user.email,
        plan: user.plan,
        credits: user.credits,
        studentVerificationStatus: user.studentVerificationStatus,
        studentCollegeName: user.studentCollegeName,
        studentRejectReason: user.studentRejectReason,
        proAccessUntil: user.proAccessUntil,
      },
    });
  } catch (error) {
    console.error("Review Student Request Error:", error);
    res.status(500).json({ success: false, message: "Failed to update student verification status" });
  }
};
