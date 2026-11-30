
import mongoose from "mongoose";
import User from "../models/User.js";

const ALLOWED_QUANTITIES = [
  0.25,
  0.5,
  0.75,
  1,
  1.25,
  1.5,
  1.75,
  2,
];

// Get customers with search, status filter and pagination
export const getCustomers = async (req, res) => {
  try {
    const {
      search = "",
      status = "",
      page = "1",
      limit = "10",
    } = req.query;

    const pageNumber = Number(page);
    const limitNumber = Number(limit);

    if (
      !Number.isInteger(pageNumber) ||
      pageNumber < 1 ||
      !Number.isInteger(limitNumber) ||
      limitNumber < 1 ||
      limitNumber > 100
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid pagination values.",
      });
    }

    const normalizedStatus = status.trim().toUpperCase();

    if (
      normalizedStatus &&
      !["ACTIVE", "INACTIVE"].includes(normalizedStatus)
    ) {
      return res.status(400).json({
        success: false,
        message: "Status must be ACTIVE or INACTIVE.",
      });
    }

    const filter = { role: "CUSTOMER" };

    if (normalizedStatus) {
      filter.status = normalizedStatus;
    }

    const normalizedSearch = search.trim();

    if (normalizedSearch) {
      const escapedSearch = normalizedSearch.replace(
        /[.*+?^${}()|[\]\\]/g,
        "\\$&"
      );

      filter.$or = [
        { fullName: { $regex: escapedSearch, $options: "i" } },
        { mobile: { $regex: escapedSearch, $options: "i" } },
      ];
    }

    const skip = (pageNumber - 1) * limitNumber;

    const [customers, totalCustomers] = await Promise.all([
      User.find(filter)
        .select("fullName mobile email status milkSchedule createdAt")
        .sort({ fullName: 1, _id: 1 })
        .skip(skip)
        .limit(limitNumber)
        .lean(),

      User.countDocuments(filter),
    ]);

    return res.status(200).json({
      success: true,
      message: "Customers retrieved successfully.",
      pagination: {
        currentPage: pageNumber,
        limit: limitNumber,
        totalCustomers,
        totalPages: Math.ceil(totalCustomers / limitNumber),
      },
      customers,
    });
  } catch (error) {
    console.error("Get customers error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve customers.",
    });
  }
};

// Get one customer's profile details
export const getCustomerById = async (req, res) => {
  try {
    const { customerId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(customerId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid customer ID.",
      });
    }

    const customer = await User.findOne({
      _id: customerId,
      role: "CUSTOMER",
    })
      .select(
        "fullName mobile email status milkSchedule createdAt updatedAt"
      )
      .lean();

    if (!customer) {
      return res.status(404).json({
        success: false,
        message: "Customer not found.",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Customer details retrieved successfully.",
      customer: {
        id: customer._id,
        fullName: customer.fullName,
        mobile: customer.mobile,
        email: customer.email || null,
        status: customer.status,
        registrationDate: customer.createdAt,
        lastUpdated: customer.updatedAt,
        milkSchedule: {
          morning: customer.milkSchedule?.morning ?? null,
          evening: customer.milkSchedule?.evening ?? null,
        },
      },
      history: {
        milkEntries: [],
        payments: [],
        note: "Milk and payment history will be available after those modules are implemented.",
      },
    });
  } catch (error) {
    console.error("Get customer details error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve customer details.",
    });
  }
};

// Activate or deactivate a customer account
export const updateCustomerStatus = async (req, res) => {
  try {
    const { customerId } = req.params;
    const { status } = req.body || {};

    if (!mongoose.Types.ObjectId.isValid(customerId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid customer ID.",
      });
    }

    if (!["ACTIVE", "INACTIVE"].includes(status)) {
      return res.status(400).json({
        success: false,
        message: "Status must be ACTIVE or INACTIVE.",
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

    if (customer.status === status) {
      return res.status(200).json({
        success: true,
        message: `Customer is already ${status.toLowerCase()}.`,
        customer: {
          id: customer._id,
          fullName: customer.fullName,
          mobile: customer.mobile,
          status: customer.status,
        },
      });
    }

    customer.status = status;
    await customer.save();

    return res.status(200).json({
      success: true,
      message: `Customer account ${status.toLowerCase()} successfully.`,
      customer: {
        id: customer._id,
        fullName: customer.fullName,
        mobile: customer.mobile,
        status: customer.status,
      },
    });
  } catch (error) {
    console.error("Update customer status error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to update customer status.",
    });
  }
};

// Update a customer's regular Morning and Evening milk schedule
export const updateCustomerMilkSchedule = async (req, res) => {
  try {
    const { customerId } = req.params;
    const { morning, evening } = req.body || {};

    if (!mongoose.Types.ObjectId.isValid(customerId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid customer ID.",
      });
    }

    const hasMorning = Object.prototype.hasOwnProperty.call(
      req.body || {},
      "morning"
    );

    const hasEvening = Object.prototype.hasOwnProperty.call(
      req.body || {},
      "evening"
    );

    if (!hasMorning && !hasEvening) {
      return res.status(400).json({
        success: false,
        message: "Provide morning, evening, or both quantities.",
      });
    }

    if (
      hasMorning &&
      morning !== null &&
      !ALLOWED_QUANTITIES.includes(morning)
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid morning quantity. Choose a value from 0.25 L to 2 L in 0.25 L increments, or null.",
      });
    }

    if (
      hasEvening &&
      evening !== null &&
      !ALLOWED_QUANTITIES.includes(evening)
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid evening quantity. Choose a value from 0.25 L to 2 L in 0.25 L increments, or null.",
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

    if (hasMorning) {
      customer.set("milkSchedule.morning", morning);
    }

    if (hasEvening) {
      customer.set("milkSchedule.evening", evening);
    }

    await customer.save();

    return res.status(200).json({
      success: true,
      message: "Customer milk schedule updated successfully.",
      customer: {
        id: customer._id,
        fullName: customer.fullName,
        mobile: customer.mobile,
        milkSchedule: {
          morning: customer.milkSchedule?.morning ?? null,
          evening: customer.milkSchedule?.evening ?? null,
        },
      },
    });
  } catch (error) {
    console.error("Update customer milk schedule error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to update customer milk schedule.",
    });
  }
};
