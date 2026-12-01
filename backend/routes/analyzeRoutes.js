import express from "express";
import multer from "multer";
import { analyzeResume, analyzeResearchPaper } from "../controllers/analyzeController.js";
import { authUser } from "../middleware/authUser.js";

const router = express.Router();

const ALLOWED_MIME_TYPES = new Set([
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
]);

const storage = multer.memoryStorage();

const upload = multer({
  storage,
  limits: {
    fileSize: 12 * 1024 * 1024,
    files: 1,
  },
  fileFilter: (_req, file, cb) => {
    const ext = (file.originalname || "").toLowerCase();
    const isAllowedExt = ext.endsWith(".pdf") || ext.endsWith(".docx");
    if (ALLOWED_MIME_TYPES.has(file.mimetype) || isAllowedExt) {
      return cb(null, true);
    }
    return cb(new Error("INVALID_FILE_TYPE"));
  },
});

const handleUpload = (fieldName) => (req, res, next) => {
  upload.single(fieldName)(req, res, (err) => {
    if (err) {
      if (err.message === "INVALID_FILE_TYPE") {
        return res.status(400).json({
          success: false,
          message: "Unsupported file format. Only PDF and DOCX documents are allowed.",
        });
      }
      if (err.code === "LIMIT_FILE_SIZE") {
        return res.status(413).json({
          success: false,
          message: "File exceeds maximum 12MB size limit.",
        });
      }
      return res.status(400).json({
        success: false,
        message: "Invalid file upload.",
      });
    }
    next();
  });
};

/* =================
   RESUME ANALYZER (Authenticated)
================= */
router.post("/resume", authUser, handleUpload("resume"), analyzeResume);

/* =================
   RESEARCH PAPER (Authenticated)
================= */
router.post("/research-paper", authUser, handleUpload("paper"), analyzeResearchPaper);

export default router;
