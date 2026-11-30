
import mongoose from "mongoose";
import User from "../models/User.js";
import Bill from "../models/Bill.js";
import CustomerAccount from "../models/CustomerAccount.js";
import CustomerCreditTransaction from "../models/CustomerCreditTransaction.js";
import { notifyCustomer } from "../services/notificationService.js";

const toPaise = (amount) => Math.round(Number(amount || 0) * 100);
const toRupees = (paise) => Number((paise / 100).toFixed(2));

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

// Admin: view one customer's available credit.
export const getCustomerCredit = async (req, res) => {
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
    }).select("fullName mobile");

    if (!customer) {
      return res.status(404).json({
        success: false,
        message: "Customer not found.",
      });
    }

    const account = await CustomerAccount.findOne({
      customer: customerId,
    }).lean();

    return res.status(200).json({
      success: true,
      data: {
        customer,
        availableCredit: account?.availableCredit || 0,
        currency: account?.currency || "INR",
      },
    });
  } catch (error) {
    console.error("Get customer credit error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve customer credit.",
    });
  }
};

// Admin: apply customer credit to outstanding bills in FIFO order.
export const applyCustomerCredit = async (req, res) => {
  const { customerId } = req.params;

  if (!mongoose.Types.ObjectId.isValid(customerId)) {
    return res.status(400).json({
      success: false,
      message: "Invalid customer ID.",
    });
  }

  const session = await mongoose.startSession();

  try {
    let result;

    await session.withTransaction(async () => {
      const customer = await User.findOne({
        _id: customerId,
        role: "CUSTOMER",
      }).session(session);

      if (!customer) {
        const error = new Error("Customer not found.");
        error.statusCode = 404;
        throw error;
      }

      const account = await CustomerAccount.findOne({
        customer: customerId,
      }).session(session);

      if (!account || toPaise(account.availableCredit) <= 0) {
        const error = new Error("This customer has no available credit.");
        error.statusCode = 400;
        throw error;
      }

      let remainingPaise = toPaise(account.availableCredit);

      const outstandingBills = await Bill.find({
        customer: customerId,
        balanceDue: { $gt: 0 },
      })
        .sort({ periodStart: 1, createdAt: 1, _id: 1 })
        .session(session);

      const applications = [];

      for (const bill of outstandingBills) {
        if (remainingPaise <= 0) break;

        const billBalancePaise = toPaise(bill.balanceDue);
        const appliedPaise = Math.min(
          remainingPaise,
          billBalancePaise
        );

        if (appliedPaise <= 0) continue;

        bill.creditApplied = toRupees(
          toPaise(bill.creditApplied || 0) + appliedPaise
        );

        await bill.save({ session });

        const appliedAmount = toRupees(appliedPaise);

        applications.push({
          bill: bill._id,
          billingMonth: bill.billingMonth,
          billingYear: bill.billingYear,
          appliedAmount,
          remainingBillBalance: bill.balanceDue,
        });

        await CustomerCreditTransaction.create(
          [
            {
              customer: customerId,
              account: account._id,
              type: "DEBIT",
              source: "BILL_APPLICATION",
              amount: appliedAmount,
              referenceBill: bill._id,
              description: "Customer credit applied to outstanding bill.",
              createdBy: req.user._id,
              transactionDate: new Date(),
            },
          ],
          { session }
        );

        remainingPaise -= appliedPaise;
      }

      const totalAppliedPaise =
        toPaise(account.availableCredit) - remainingPaise;

      if (totalAppliedPaise === 0) {
        const error = new Error(
          "There are no outstanding bills to apply this credit to."
        );
        error.statusCode = 400;
        throw error;
      }

      account.availableCredit = toRupees(remainingPaise);
      account.lastTransactionAt = new Date();

      await account.save({ session });

      result = {
        customerId,
        totalApplied: toRupees(totalAppliedPaise),
        remainingCredit: account.availableCredit,
        applications,
      };
    });

    await notifyCustomer(customerId, {
      type: "CREDIT_APPLIED",
      title: "Account credit applied",
      message: `Rs. ${Number(result.totalApplied || 0).toFixed(2)} of your available credit was applied to outstanding bills.`,
      metadata: { totalApplied: result.totalApplied },
    });

    return res.status(200).json({
      success: true,
      message: "Customer credit applied successfully.",
      data: result,
    });
  } catch (error) {
    console.error("Apply customer credit error:", error);

    return res.status(error.statusCode || 500).json({
      success: false,
      message: error.message || "Failed to apply customer credit.",
    });
  } finally {
    await session.endSession();
  }
};

// Admin: view a customer's credit transaction history.
export const getCustomerCreditTransactions = async (req, res) => {
  try {
    const { customerId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(customerId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid customer ID.",
      });
    }

    const customerExists = await User.exists({
      _id: customerId,
      role: "CUSTOMER",
    });

    if (!customerExists) {
      return res.status(404).json({
        success: false,
        message: "Customer not found.",
      });
    }

    const { page, limit, skip } = getPagination(req.query);
    const filter = { customer: customerId };

    const [transactions, total] = await Promise.all([
      CustomerCreditTransaction.find(filter)
        .populate("referencePayment", "amountReceived paymentDate paymentMethod")
        .populate("referenceBill", "billingMonth billingYear periodStart periodEnd")
        .populate("referenceAdjustment", "type amount reason")
        .populate("createdBy", "fullName")
        .sort({ transactionDate: -1, createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      CustomerCreditTransaction.countDocuments(filter),
    ]);

    return res.status(200).json({
      success: true,
      data: {
        transactions,
        pagination: {
          total,
          page,
          limit,
          totalPages: Math.ceil(total / limit),
        },
      },
    });
  } catch (error) {
    console.error("Get customer credit transactions error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve credit transactions.",
    });
  }
};

// Customer: view their own available credit.
export const getMyCredit = async (req, res) => {
  try {
    const account = await CustomerAccount.findOne({
      customer: req.user._id,
    }).lean();

    return res.status(200).json({
      success: true,
      data: {
        availableCredit: account?.availableCredit || 0,
        currency: account?.currency || "INR",
        lastTransactionAt: account?.lastTransactionAt || null,
      },
    });
  } catch (error) {
    console.error("Get my credit error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve your credit balance.",
    });
  }
};

// Customer: view only their own credit transactions.
export const getMyCreditTransactions = async (req, res) => {
  try {
    const { page, limit, skip } = getPagination(req.query);
    const filter = { customer: req.user._id };

    const [transactions, total] = await Promise.all([
      CustomerCreditTransaction.find(filter)
        .populate("referencePayment", "amountReceived paymentDate paymentMethod")
        .populate("referenceBill", "billingMonth billingYear periodStart periodEnd")
        .populate("referenceAdjustment", "type amount reason")
        .sort({ transactionDate: -1, createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      CustomerCreditTransaction.countDocuments(filter),
    ]);

    return res.status(200).json({
      success: true,
      data: {
        transactions,
        pagination: {
          total,
          page,
          limit,
          totalPages: Math.ceil(total / limit),
        },
      },
    });
  } catch (error) {
    console.error("Get my credit transactions error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve your credit transactions.",
    });
  }
};
