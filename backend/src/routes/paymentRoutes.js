
import express from "express";
import {
  recordPayment,
  reversePayment,
} from "../controllers/paymentController.js";
import {
  getAllPayments,
  getPaymentById,
} from "../controllers/paymentHistoryController.js";
import { protect, authorize } from "../middleware/authMiddleware.js";

import { downloadPaymentReceiptPdf } from "../controllers/pdfController.js";

const router = express.Router();

router.use(protect, authorize("ADMIN"));

router.get("/", getAllPayments);
router.post("/", recordPayment);
router.get("/:paymentId/receipt", downloadPaymentReceiptPdf);
router.get("/:paymentId", getPaymentById);
router.patch("/:paymentId/reverse", reversePayment);

export default router;
