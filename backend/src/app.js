
import express from "express";
import cors from "cors";
import helmet from "helmet";
import mongoose from "mongoose";

import authRoutes from "./routes/authRoutes.js";
import customerRoutes from "./routes/customerRoutes.js";
import adminRoutes from "./routes/adminRoutes.js";
import milkEntryRoutes from "./routes/milkEntryRoutes.js";
import billRoutes from "./routes/billRoutes.js";
import customerBillRoutes from "./routes/customerBillRoutes.js";
import paymentRoutes from "./routes/paymentRoutes.js";
import customerPaymentRoutes from "./routes/customerPaymentRoutes.js";
import creditRoutes from "./routes/creditRoutes.js";
import customerCreditRoutes from "./routes/customerCreditRoutes.js";
import billAdjustmentRoutes from "./routes/billAdjustmentRoutes.js";
import dashboardRoutes from "./routes/dashboardRoutes.js";
import customerDashboardRoutes from "./routes/customerDashboardRoutes.js";
import customerMilkEntryRoutes from "./routes/customerMilkEntryRoutes.js";
import notificationRoutes from "./routes/notificationRoutes.js";
import { rateLimit } from "express-rate-limit";
const app = express();
// Render runs behind a reverse proxy.
// Trust the nearest proxy so rate limiting uses the client's IP.
app.set("trust proxy", 1);

const passwordResetLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: {
    success: false,
    message: "Too many password reset requests. Please try again later.",
  },
});
app.use(helmet());

app.use(
  cors({
    origin: process.env.CLIENT_URL || "http://localhost:5173",
    credentials: true
  })
);

app.use(express.json());

// Liveness: confirms that the API process is responding.
app.get("/api/v1/health", (req, res) => {
  res.status(200).json({
    success: true,
    message: "Raithu Palu API is running."
  });
});

// Readiness: confirms that the API can access MongoDB.
app.get("/api/v1/ready", (req, res) => {
  const databaseConnected = mongoose.connection.readyState === 1;

  if (!databaseConnected) {
    return res.status(503).json({
      success: false,
      message: "Raithu Palu API is not ready.",
      database: "Disconnected"
    });
  }

  return res.status(200).json({
    success: true,
    message: "Raithu Palu API is ready.",
    database: "Connected"
  });
});

// Dashboard routes must be mounted before broader role routes.
app.use("/api/v1/admin/dashboard", dashboardRoutes);
app.use("/api/v1/customer/dashboard", customerDashboardRoutes);
app.use("/api/v1/customer/milk-entries", customerMilkEntryRoutes);
app.use("/api/v1/notifications", notificationRoutes);

app.use("/api/v1/auth/forgot-password", passwordResetLimiter);
app.use("/api/v1/auth/verify-reset-otp", passwordResetLimiter);
app.use("/api/v1/auth/reset-password", passwordResetLimiter);

app.use("/api/v1/auth", authRoutes);
app.use("/api/v1/customer", customerRoutes);
app.use("/api/v1/admin", adminRoutes);
app.use("/api/v1/admin/milk-entries", milkEntryRoutes);
app.use("/api/v1/admin/bills", billRoutes);
app.use("/api/v1/customer/bills", customerBillRoutes);
app.use("/api/v1/admin/payments", paymentRoutes);
app.use("/api/v1/customer/payments", customerPaymentRoutes);
app.use("/api/v1/admin/credits", creditRoutes);
app.use("/api/v1/customer/credit", customerCreditRoutes);
app.use("/api/v1/admin/bill-adjustments", billAdjustmentRoutes);

export default app;
