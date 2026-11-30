
import mongoose from "mongoose";
import Payment from "../models/Payment.js";

const getPagination = (query) => {
  const page = Math.max(1, Number.parseInt(query.page, 10) || 1);
  const limit = Math.min(
    100,
    Math.max(1, Number.parseInt(query.limit, 10) || 10)
  );

  return {
    page,
    limit,
    skip: (page - 1) * limit,
  };
};

const buildDateFilter = (query, res) => {
  const filter = {};

  const parseBusinessDate = (value, fieldName) => {
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
      res.status(400).json({
        success: false,
        message: `Invalid ${fieldName}. Use YYYY-MM-DD.`,
      });
      return null;
    }

    const [year, month, day] = value.split("-").map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));

    if (
      date.getUTCFullYear() !== year ||
      date.getUTCMonth() !== month - 1 ||
      date.getUTCDate() !== day
    ) {
      res.status(400).json({
        success: false,
        message: `Invalid ${fieldName}. Use a valid calendar date.`,
      });
      return null;
    }

    return { year, month, day };
  };

  const toIndiaMidnightUtc = ({ year, month, day }) =>
    new Date(Date.UTC(year, month - 1, day) - 330 * 60 * 1000);

  if (query.fromDate || query.toDate) {
    filter.paymentDate = {};

    let fromParts = null;
    let toParts = null;

    if (query.fromDate) {
      fromParts = parseBusinessDate(query.fromDate, "fromDate");
      if (!fromParts) return null;

      filter.paymentDate.$gte = toIndiaMidnightUtc(fromParts);
    }

    if (query.toDate) {
      toParts = parseBusinessDate(query.toDate, "toDate");
      if (!toParts) return null;

      const nextDay = new Date(
        Date.UTC(toParts.year, toParts.month - 1, toParts.day + 1)
      );

      filter.paymentDate.$lt = new Date(
        nextDay.getTime() - 330 * 60 * 1000
      );
    }

    if (
      fromParts &&
      toParts &&
      query.fromDate > query.toDate
    ) {
      res.status(400).json({
        success: false,
        message: "fromDate cannot be later than toDate.",
      });
      return null;
    }
  }

  return filter;
};
const allowedPaymentMethods = [
  "CASH",
  "UPI",
  "BANK_TRANSFER",
  "CHEQUE",
  "OTHER",
];

const validateMethodFilter = (method, res) => {
  if (method && !allowedPaymentMethods.includes(method)) {
    res.status(400).json({
      success: false,
      message: "Invalid payment method filter.",
    });
    return false;
  }

  return true;
};

// Admin: list payments across customers.
export const getAllPayments = async (req, res) => {
  try {
    const { page, limit, skip } = getPagination(req.query);
    const filter = {};

    if (req.query.customerId) {
      if (!mongoose.Types.ObjectId.isValid(req.query.customerId)) {
        return res.status(400).json({
          success: false,
          message: "Invalid customer ID.",
        });
      }

      filter.customer = req.query.customerId;
    }

    if (!validateMethodFilter(req.query.paymentMethod, res)) {
      return;
    }

    if (req.query.paymentMethod) {
      filter.paymentMethod = req.query.paymentMethod;
    }

    const dateFilter = buildDateFilter(req.query, res);

    if (!dateFilter) return;

    Object.assign(filter, dateFilter);

    const [payments, total] = await Promise.all([
      Payment.find(filter)
        .populate("customer", "fullName mobile")
        .populate("recordedBy", "fullName")
        .populate("allocations.bill", "billingMonth billingYear periodStart periodEnd balanceDue status")
        .sort({ paymentDate: -1, createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      Payment.countDocuments(filter),
    ]);

    return res.status(200).json({
      success: true,
      data: {
        payments,
        pagination: {
          total,
          page,
          limit,
          totalPages: Math.ceil(total / limit),
        },
      },
    });
  } catch (error) {
    console.error("Get all payments error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve payments.",
    });
  }
};

// Admin: view any payment.
export const getPaymentById = async (req, res) => {
  try {
    const { paymentId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(paymentId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid payment ID.",
      });
    }

    const payment = await Payment.findById(paymentId)
      .populate("customer", "fullName mobile")
      .populate("recordedBy", "fullName")
      .populate(
        "allocations.bill",
        "billingMonth billingYear periodStart periodEnd milkCharges totalPaid balanceDue status"
      )
      .lean();

    if (!payment) {
      return res.status(404).json({
        success: false,
        message: "Payment not found.",
      });
    }

    return res.status(200).json({
      success: true,
      data: { payment },
    });
  } catch (error) {
    console.error("Get payment details error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve payment details.",
    });
  }
};

// Customer: list only their own payments.
export const getMyPayments = async (req, res) => {
  try {
    const { page, limit, skip } = getPagination(req.query);
    const filter = { customer: req.user._id };

    if (!validateMethodFilter(req.query.paymentMethod, res)) {
      return;
    }

    if (req.query.paymentMethod) {
      filter.paymentMethod = req.query.paymentMethod;
    }

    const dateFilter = buildDateFilter(req.query, res);

    if (!dateFilter) return;

    Object.assign(filter, dateFilter);

    const [payments, total] = await Promise.all([
      Payment.find(filter)
        .populate(
          "allocations.bill",
          "billingMonth billingYear periodStart periodEnd"
        )
        .sort({ paymentDate: -1, createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      Payment.countDocuments(filter),
    ]);

    return res.status(200).json({
      success: true,
      data: {
        payments,
        pagination: {
          total,
          page,
          limit,
          totalPages: Math.ceil(total / limit),
        },
      },
    });
  } catch (error) {
    console.error("Get my payments error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve your payments.",
    });
  }
};

// Customer: view a payment only if it belongs to their account.
export const getMyPaymentById = async (req, res) => {
  try {
    const { paymentId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(paymentId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid payment ID.",
      });
    }

    const payment = await Payment.findOne({
      _id: paymentId,
      customer: req.user._id,
    })
      .populate(
        "allocations.bill",
        "billingMonth billingYear periodStart periodEnd"
      )
      .lean();

    if (!payment) {
      return res.status(404).json({
        success: false,
        message: "Payment not found.",
      });
    }

    return res.status(200).json({
      success: true,
      data: { payment },
    });
  } catch (error) {
    console.error("Get my payment details error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve payment details.",
    });
  }
};
