
import express from "express";
import {
  getMyBills,
  getMyBillById,
} from "../controllers/billController.js";
import { protect, authorize } from "../middleware/authMiddleware.js";

import { downloadBillPdf } from "../controllers/pdfController.js";

const router = express.Router();

router.use(protect, authorize("CUSTOMER"));

router.get("/", getMyBills);
router.get("/:billId/pdf", downloadBillPdf);
router.get("/:billId", getMyBillById);

export default router;
