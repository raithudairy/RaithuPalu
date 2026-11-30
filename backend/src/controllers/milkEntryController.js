
import mongoose from "mongoose";
import MilkEntry from "../models/MilkEntry.js";
import User from "../models/User.js";
import { notifyCustomer } from "../services/notificationService.js";

const ALLOWED_QUANTITIES = [
  0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2,
];

const ALLOWED_PRICES = [80, 90, 100];

const isValidDate = (dateString) => {
  if (
    typeof dateString !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(dateString)
  ) {
    return false;
  }

  const date = new Date(`${dateString}T00:00:00.000Z`);

  return (
    !Number.isNaN(date.getTime()) &&
    date.toISOString().slice(0, 10) === dateString
  );
};

const getDateFromString = (dateString) =>
  new Date(`${dateString}T00:00:00.000Z`);

const getTodayDateString = () => {
  const dateParts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());

  const parts = Object.fromEntries(
    dateParts
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, part.value])
  );

  return `${parts.year}-${parts.month}-${parts.day}`;
};

// CREATE MILK ENTRY
export const createMilkEntry = async (req, res) => {
  try {
    const {
      customerId,
      deliveryDate,
      session,
      quantity,
      pricePerLitre = 80,
    } = req.body;

    if (!customerId || !mongoose.isValidObjectId(customerId)) {
      return res.status(400).json({
        success: false,
        message: "A valid customer ID is required.",
      });
    }

    if (!isValidDate(deliveryDate)) {
      return res.status(400).json({
        success: false,
        message: "A valid delivery date in YYYY-MM-DD format is required.",
      });
    }

    if (deliveryDate > getTodayDateString()) {
      return res.status(400).json({
        success: false,
        message: "Future delivery dates are not allowed.",
      });
    }

    if (!["MORNING", "EVENING"].includes(session)) {
      return res.status(400).json({
        success: false,
        message: "Session must be MORNING or EVENING.",
      });
    }

    if (!ALLOWED_PRICES.includes(Number(pricePerLitre))) {
      return res.status(400).json({
        success: false,
        message: "Price must be 80, 90, or 100.",
      });
    }

    const customer = await User.findOne({
      _id: customerId,
      role: "CUSTOMER",
    });

    if (!customer) {
      return res.status(404).json({
        success: false,
        message: "Customer not found.",
      });
    }

    if (customer.status !== "ACTIVE") {
      return res.status(400).json({
        success: false,
        message: "Milk entry cannot be created for an inactive customer.",
      });
    }

    // Use the customer's schedule only when quantity is omitted.
    const sessionKey = session.toLowerCase();

    const finalQuantity =
      quantity === undefined
        ? customer.milkSchedule?.[sessionKey]
        : Number(quantity);

    if (
      finalQuantity === null ||
      finalQuantity === undefined
    ) {
      return res.status(400).json({
        success: false,
        message: `No ${sessionKey} milk schedule exists for this customer. Provide a quantity manually or update the customer's schedule.`,
      });
    }

    if (!ALLOWED_QUANTITIES.includes(finalQuantity)) {
      return res.status(400).json({
        success: false,
        message: "Invalid milk quantity. Allowed quantities are 0.25L to 2L in 0.25L increments.",
      });
    }

    const finalPrice = Number(pricePerLitre);

    const milkEntry = await MilkEntry.create({
      customer: customer._id,
      deliveryDate: getDateFromString(deliveryDate),
      session,
      quantity: finalQuantity,
      pricePerLitre: finalPrice,
      amount: Number(
        (finalQuantity * finalPrice).toFixed(2)
      ),
      createdBy: req.user._id,
    });

    await notifyCustomer(customer._id, {
      type: "MILK_ENTRY_CREATED",
      title: "Milk entry recorded",
      message: `${session} milk entry of ${finalQuantity} L was recorded for ${deliveryDate}.`,
      metadata: { milkEntryId: String(milkEntry._id), deliveryDate, session },
    });

    return res.status(201).json({
      success: true,
      message: "Milk entry created successfully.",
      data: milkEntry,
    });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message:
          "A milk entry already exists for this customer, date, and session.",
      });
    }

    console.error("Create milk entry error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to create milk entry.",
    });
  }
};

// GET MILK ENTRIES
export const getMilkEntries = async (req, res) => {
  try {
    const {
      date,
      customerId,
      session,
      page = 1,
      limit = 20,
    } = req.query;

    const filter = {
      isDeleted: { $ne: true },
    };

    if (date) {
      if (!isValidDate(date)) {
        return res.status(400).json({
          success: false,
          message: "Invalid date. Use YYYY-MM-DD format.",
        });
      }

      filter.deliveryDate = getDateFromString(date);
    }

    if (customerId) {
      if (!mongoose.isValidObjectId(customerId)) {
        return res.status(400).json({
          success: false,
          message: "Invalid customer ID.",
        });
      }

      filter.customer = customerId;
    }

    if (session) {
      if (!["MORNING", "EVENING"].includes(session)) {
        return res.status(400).json({
          success: false,
          message: "Session must be MORNING or EVENING.",
        });
      }

      filter.session = session;
    }

    const parsedPage = Math.max(Number.parseInt(page, 10) || 1, 1);
    const parsedLimit = Math.min(
      Math.max(Number.parseInt(limit, 10) || 20, 1),
      100
    );

    const skip = (parsedPage - 1) * parsedLimit;

    const [entries, totalEntries] = await Promise.all([
      MilkEntry.find(filter)
        .populate("customer", "fullName mobile")
        .populate("createdBy", "fullName")
        .sort({ deliveryDate: -1, session: 1 })
        .skip(skip)
        .limit(parsedLimit),

      MilkEntry.countDocuments(filter),
    ]);

    return res.status(200).json({
      success: true,
      data: entries,
      pagination: {
        currentPage: parsedPage,
        limit: parsedLimit,
        totalEntries,
        totalPages: Math.ceil(totalEntries / parsedLimit),
      },
    });
  } catch (error) {
    console.error("Get milk entries error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve milk entries.",
    });
  }
};

// GET DAILY MILK SUMMARY
export const getDailyMilkSummary = async (req, res) => {
  try {
    const { date } = req.query;

    if (!isValidDate(date)) {
      return res.status(400).json({
        success: false,
        message: "A valid date in YYYY-MM-DD format is required.",
      });
    }

    const selectedDate = getDateFromString(date);

    const summary = await MilkEntry.aggregate([
      {
        $match: {
          deliveryDate: selectedDate,
          isDeleted: { $ne: true },
        },
      },
      {
        $group: {
          _id: null,
          morningQuantity: {
            $sum: {
              $cond: [
                { $eq: ["$session", "MORNING"] },
                "$quantity",
                0,
              ],
            },
          },
          eveningQuantity: {
            $sum: {
              $cond: [
                { $eq: ["$session", "EVENING"] },
                "$quantity",
                0,
              ],
            },
          },
          totalQuantity: {
            $sum: "$quantity",
          },
          customers: {
            $addToSet: "$customer",
          },
        },
      },
      {
        $project: {
          _id: 0,
          morningQuantity: 1,
          eveningQuantity: 1,
          totalQuantity: 1,
          customersServed: { $size: "$customers" },
        },
      },
    ]);

    const result = summary[0] || {
      morningQuantity: 0,
      eveningQuantity: 0,
      totalQuantity: 0,
      customersServed: 0,
    };

    return res.status(200).json({
      success: true,
      date,
      data: result,
    });
  } catch (error) {
    console.error("Daily milk summary error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to generate daily milk summary.",
    });
  }
};

// EDIT MILK ENTRY
export const updateMilkEntry = async (req, res) => {
  try {
    const { entryId } = req.params;
    const {
      deliveryDate,
      session,
      quantity,
      pricePerLitre,
      reason,
    } = req.body;

    if (!mongoose.isValidObjectId(entryId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid milk entry ID.",
      });
    }

    if (
      typeof reason !== "string" ||
      !reason.trim() ||
      reason.trim().length > 500
    ) {
      return res.status(400).json({
        success: false,
        message: "A correction reason (maximum 500 characters) is required.",
      });
    }

    const hasEditableField =
      deliveryDate !== undefined ||
      session !== undefined ||
      quantity !== undefined ||
      pricePerLitre !== undefined;

    if (!hasEditableField) {
      return res.status(400).json({
        success: false,
        message: "Provide at least one field to update.",
      });
    }

    const milkEntry = await MilkEntry.findById(entryId);

    if (!milkEntry || milkEntry.isDeleted === true) {
      return res.status(404).json({
        success: false,
        message: "Active milk entry not found.",
      });
    }

    const oldValues = {
      deliveryDate: milkEntry.deliveryDate,
      session: milkEntry.session,
      quantity: milkEntry.quantity,
      pricePerLitre: milkEntry.pricePerLitre,
      amount: milkEntry.amount,
    };

    if (deliveryDate !== undefined) {
      if (!isValidDate(deliveryDate)) {
        return res.status(400).json({
          success: false,
          message: "Invalid delivery date. Use YYYY-MM-DD format.",
        });
      }

      if (deliveryDate > getTodayDateString()) {
        return res.status(400).json({
          success: false,
          message: "Future delivery dates are not allowed.",
        });
      }

      milkEntry.deliveryDate = getDateFromString(deliveryDate);
    }

    if (session !== undefined) {
      if (!["MORNING", "EVENING"].includes(session)) {
        return res.status(400).json({
          success: false,
          message: "Session must be MORNING or EVENING.",
        });
      }

      milkEntry.session = session;
    }

    if (quantity !== undefined) {
      if (!ALLOWED_QUANTITIES.includes(Number(quantity))) {
        return res.status(400).json({
          success: false,
          message: "Invalid milk quantity.",
        });
      }

      milkEntry.quantity = Number(quantity);
    }

    if (pricePerLitre !== undefined) {
      if (!ALLOWED_PRICES.includes(Number(pricePerLitre))) {
        return res.status(400).json({
          success: false,
          message: "Price must be 80, 90, or 100.",
        });
      }

      milkEntry.pricePerLitre = Number(pricePerLitre);
    }

    const newAmount = Number(
      (milkEntry.quantity * milkEntry.pricePerLitre).toFixed(2)
    );

    const newValues = {
      deliveryDate: milkEntry.deliveryDate,
      session: milkEntry.session,
      quantity: milkEntry.quantity,
      pricePerLitre: milkEntry.pricePerLitre,
      amount: newAmount,
    };

    const hasActualChange =
      oldValues.deliveryDate.getTime() !==
        newValues.deliveryDate.getTime() ||
      oldValues.session !== newValues.session ||
      oldValues.quantity !== newValues.quantity ||
      oldValues.pricePerLitre !== newValues.pricePerLitre;

    if (!hasActualChange) {
      return res.status(400).json({
        success: false,
        message: "The supplied values are identical to the existing entry.",
      });
    }

    milkEntry.correctionHistory.push({
      oldValues,
      newValues,
      reason: reason.trim(),
      changedBy: req.user._id,
      changedAt: new Date(),
    });

    await milkEntry.save();

    await notifyCustomer(milkEntry.customer, {
      type: "MILK_ENTRY_UPDATED",
      title: "Milk entry updated",
      message: `Your ${milkEntry.session.toLowerCase()} milk entry for ${milkEntry.deliveryDate.toISOString().slice(0, 10)} was corrected.`,
      metadata: { milkEntryId: String(milkEntry._id) },
    });

    return res.status(200).json({
      success: true,
      message: "Milk entry corrected successfully.",
      data: milkEntry,
    });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message:
          "Another milk entry already exists for this customer, date, and session.",
      });
    }

    console.error("Update milk entry error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to update milk entry.",
    });
  }
};

// SOFT DELETE MILK ENTRY
export const deleteMilkEntry = async (req, res) => {
  try {
    const { entryId } = req.params;
    const { reason } = req.body;

    if (!mongoose.isValidObjectId(entryId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid milk entry ID.",
      });
    }

    if (
      typeof reason !== "string" ||
      !reason.trim() ||
      reason.trim().length > 500
    ) {
      return res.status(400).json({
        success: false,
        message: "A deletion reason (maximum 500 characters) is required.",
      });
    }

    const milkEntry = await MilkEntry.findById(entryId);

    if (!milkEntry || milkEntry.isDeleted === true) {
      return res.status(404).json({
        success: false,
        message: "Active milk entry not found.",
      });
    }

    milkEntry.isDeleted = true;
    milkEntry.deletedAt = new Date();
    milkEntry.deletedBy = req.user._id;
    milkEntry.deletionReason = reason.trim();

    await milkEntry.save();

    await notifyCustomer(milkEntry.customer, {
      type: "MILK_ENTRY_DELETED",
      title: "Milk entry removed",
      message: `Your ${milkEntry.session.toLowerCase()} milk entry for ${milkEntry.deliveryDate.toISOString().slice(0, 10)} was removed.`,
      metadata: { milkEntryId: String(milkEntry._id) },
    });

    return res.status(200).json({
      success: true,
      message: "Milk entry deleted successfully. The record is retained.",
      data: {
        entryId: milkEntry._id,
        isDeleted: milkEntry.isDeleted,
        deletedAt: milkEntry.deletedAt,
        deletedBy: milkEntry.deletedBy,
        deletionReason: milkEntry.deletionReason,
      },
    });
  } catch (error) {
    console.error("Delete milk entry error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to delete milk entry.",
    });
  }
};
