
import express from "express";

import {
  protect,
  authorize,
} from "../middleware/authMiddleware.js";

import {
  getCustomers,
  getCustomerById,
  updateCustomerStatus,
  updateCustomerMilkSchedule,
} from "../controllers/adminController.js";

const router = express.Router();

// All Admin routes require authentication and ADMIN role
router.use(protect, authorize("ADMIN"));

// Verify Admin access
router.get("/me", (req, res) => {
  res.status(200).json({
    success: true,
    message: "Admin access verified.",
    user: {
      id: req.user._id,
      fullName: req.user.fullName,
      mobile: req.user.mobile,
      role: req.user.role,
    },
  });
});

// Get all customers
router.get("/customers", getCustomers);

// Get one customer's details
router.get("/customers/:customerId", getCustomerById);

// Activate or deactivate a customer
router.patch(
  "/customers/:customerId/status",
  updateCustomerStatus
);

// Update customer's regular milk schedule
router.patch(
  "/customers/:customerId/milk-schedule",
  updateCustomerMilkSchedule
);

export default router;
