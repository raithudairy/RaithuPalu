
import express from "express";
import {
  getMyPayments,
  getMyPaymentById,
} from "../controllers/paymentHistoryController.js";
import { protect, authorize } from "../middleware/authMiddleware.js";

import { downloadPaymentReceiptPdf } from "../controllers/pdfController.js";

const router = express.Router();

router.use(protect, authorize("CUSTOMER"));

router.get("/", getMyPayments);
router.get("/:paymentId/receipt", downloadPaymentReceiptPdf);
router.get("/:paymentId", getMyPaymentById);

export default router;
