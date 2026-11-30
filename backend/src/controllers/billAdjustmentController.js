import mongoose from "mongoose";
import Bill from "../models/Bill.js";
import BillAdjustment from "../models/BillAdjustment.js";

const toPaise = (amount) =>
  Math.round(Number(amount || 0) * 100);

// Admin: create a pending adjustment against an original paid bill.
export const createBillAdjustment = async (req, res) => {
  const { originalBillId, type, amount, reason } = req.body;

  if (!mongoose.Types.ObjectId.isValid(originalBillId)) {
    return res.status(400).json({
      success: false,
      message: "A valid original bill ID is required.",
    });
  }

  if (!["CREDIT", "DEBIT"].includes(type)) {
    return res.status(400).json({
      success: false,
      message: "Adjustment type must be CREDIT or DEBIT.",
    });
  }

  const adjustmentAmount = Number(amount);

  if (
    !Number.isFinite(adjustmentAmount) ||
    adjustmentAmount <= 0 ||
    !Number.isSafeInteger(toPaise(adjustmentAmount))
  ) {
    return res.status(400).json({
      success: false,
      message:
        "Adjustment amount must be positive with at most two decimal places.",
    });
  }

  if (
    typeof reason !== "string" ||
    reason.trim().length < 3 ||
    reason.trim().length > 500
  ) {
    return res.status(400).json({
      success: false,
      message: "A reason between 3 and 500 characters is required.",
    });
  }

  try {
    const originalBill = await Bill.findById(originalBillId);

    if (!originalBill) {
      return res.status(404).json({
        success: false,
        message: "Original bill not found.",
      });
    }

    if (originalBill.status !== "PAID" || originalBill.balanceDue > 0) {
      return res.status(400).json({
        success: false,
        message:
          "Adjustments can only be created against fully paid bills.",
      });
    }

    const adjustment = await BillAdjustment.create({
      customer: originalBill.customer,
      originalBill: originalBill._id,
      type,
      amount: adjustmentAmount,
      reason: reason.trim(),
      createdBy: req.user._id,
    });

    return res.status(201).json({
      success: true,
      message: "Bill adjustment created and marked as pending.",
      data: { adjustment },
    });
  } catch (error) {
    console.error("Create bill adjustment error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to create bill adjustment.",
    });
  }
};

// Admin: list adjustments, optionally filtered by customer and status.
export const getBillAdjustments = async (req, res) => {
  try {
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

    if (req.query.status) {
      if (
        !["PENDING", "APPLIED", "CANCELLED"].includes(
          req.query.status
        )
      ) {
        return res.status(400).json({
          success: false,
          message: "Invalid adjustment status.",
        });
      }

      filter.status = req.query.status;
    }

    const page = Math.max(
      1,
      Number.parseInt(req.query.page, 10) || 1
    );

    const limit = Math.min(
      100,
      Math.max(1, Number.parseInt(req.query.limit, 10) || 10)
    );

    const skip = (page - 1) * limit;

    const [adjustments, total] = await Promise.all([
      BillAdjustment.find(filter)
        .populate("customer", "fullName mobile")
        .populate(
          "originalBill",
          "billingMonth billingYear status"
        )
        .populate(
          "appliedToBill",
          "billingMonth billingYear status"
        )
        .populate("createdBy", "fullName")
        .populate("appliedBy", "fullName")
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),

      BillAdjustment.countDocuments(filter),
    ]);

    return res.status(200).json({
      success: true,
      data: {
        adjustments,
        pagination: {
          total,
          page,
          limit,
          totalPages: Math.ceil(total / limit),
        },
      },
    });
  } catch (error) {
    console.error("Get bill adjustments error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve bill adjustments.",
    });
  }
};

// Manual application is disabled.
// Pending adjustments are automatically processed during monthly bill generation.
export const applyBillAdjustment = async (req, res) => {
  return res.status(409).json({
    success: false,
    message:
      "Manual adjustment application is disabled. Pending adjustments are automatically processed during monthly bill generation.",
  });
};

// Admin: cancel a pending adjustment.
// Applied adjustments cannot be cancelled.
export const cancelBillAdjustment = async (req, res) => {
  const { adjustmentId } = req.params;
  const { cancellationReason } = req.body;

  if (!mongoose.Types.ObjectId.isValid(adjustmentId)) {
    return res.status(400).json({
      success: false,
      message: "Invalid adjustment ID.",
    });
  }

  if (
    typeof cancellationReason !== "string" ||
    cancellationReason.trim().length < 3 ||
    cancellationReason.trim().length > 500
  ) {
    return res.status(400).json({
      success: false,
      message:
        "A cancellation reason between 3 and 500 characters is required.",
    });
  }

  try {
    const adjustment = await BillAdjustment.findOneAndUpdate(
      {
        _id: adjustmentId,
        status: "PENDING",
      },
      {
        $set: {
          status: "CANCELLED",
          cancelledAt: new Date(),
          cancellationReason: cancellationReason.trim(),
        },
      },
      {
        new: true,
        runValidators: true,
      }
    );

    if (!adjustment) {
      const existing = await BillAdjustment.findById(adjustmentId);

      if (!existing) {
        return res.status(404).json({
          success: false,
          message: "Adjustment not found.",
        });
      }

      return res.status(400).json({
        success: false,
        message: "Only pending adjustments can be cancelled.",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Pending adjustment cancelled.",
      data: { adjustment },
    });
  } catch (error) {
    console.error("Cancel bill adjustment error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to cancel bill adjustment.",
    });
  }
};