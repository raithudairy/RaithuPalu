
import mongoose from "mongoose";
import User from "../models/User.js";
import MilkEntry from "../models/MilkEntry.js";
import Bill from "../models/Bill.js";
import Payment from "../models/Payment.js";
import CustomerAccount from "../models/CustomerAccount.js";

const getUtcDateRanges = () => {
  const now = new Date();

  const dateParts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);

  const parts = Object.fromEntries(
    dateParts
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, Number(part.value)])
  );

  const { year, month, day } = parts;

  // MilkEntry.deliveryDate is stored at UTC midnight for its business date.
  const todayStart = new Date(Date.UTC(year, month - 1, day));

  const tomorrowStart = new Date(todayStart);
  tomorrowStart.setUTCDate(tomorrowStart.getUTCDate() + 1);

  const monthStart = new Date(Date.UTC(year, month - 1, 1));
  const nextMonthStart = new Date(Date.UTC(year, month, 1));

  return {
    todayStart,
    tomorrowStart,
    monthStart,
    nextMonthStart,
    month,
    year,
  };
};

const getMilkSummary = async (filter) => {
  const [summary] = await MilkEntry.aggregate([
    {
      $match: {
        ...filter,
        isDeleted: { $ne: true },
      },
    },
    {
      $group: {
        _id: null,
        totalQuantity: { $sum: "$quantity" },
        totalAmount: { $sum: "$amount" },
        entryCount: { $sum: 1 },
      },
    },
  ]);

  return {
    totalQuantity: Number((summary?.totalQuantity || 0).toFixed(2)),
    totalAmount: Number((summary?.totalAmount || 0).toFixed(2)),
    entryCount: summary?.entryCount || 0,
  };
};

// Calculate opening balance from the current outstanding balances
// of all bills strictly older than the selected bill.
const getDynamicOpeningBalance = async (customerId, periodStart) => {
  if (!periodStart) return 0;

  const [result] = await Bill.aggregate([
    {
      $match: {
        customer: new mongoose.Types.ObjectId(customerId),
        periodStart: { $lt: periodStart },
      },
    },
    {
      $group: {
        _id: null,
        openingBalance: { $sum: "$balanceDue" },
      },
    },
  ]);

  return Number((result?.openingBalance || 0).toFixed(2));
};

// Add dynamic statement fields without changing stored bill records.
const addDynamicStatementValues = async (customerId, bill) => {
  if (!bill) return null;

  const openingBalance = await getDynamicOpeningBalance(
    customerId,
    bill.periodStart
  );

  return {
    ...bill,
    openingBalance,
    statementTotalDue: Number(
      (openingBalance + Number(bill.periodAmountDue || 0)).toFixed(2)
    ),
  };
};

// Admin dashboard summary.
export const getAdminDashboardSummary = async (req, res) => {
  try {
    const {
      todayStart,
      tomorrowStart,
      monthStart,
      nextMonthStart,
    } = getUtcDateRanges();

    const [
      totalCustomers,
      activeCustomers,
      todayMilk,
      monthlyMilk,
      monthlyPayments,
      outstandingBills,
      billStatusCounts,
      recentPayments,
    ] = await Promise.all([
      User.countDocuments({ role: "CUSTOMER" }),

      User.countDocuments({
        role: "CUSTOMER",
        status: "ACTIVE",
      }),

      getMilkSummary({
        deliveryDate: {
          $gte: todayStart,
          $lt: tomorrowStart,
        },
      }),

      getMilkSummary({
        deliveryDate: {
          $gte: monthStart,
          $lt: nextMonthStart,
        },
      }),

      Payment.aggregate([
        {
          $match: {
            paymentDate: {
              $gte: monthStart,
              $lt: nextMonthStart,
            },
            status: { $ne: "REVERSED" },
          },
        },
        {
          $group: {
            _id: null,
            totalCollected: { $sum: "$amountReceived" },
            paymentCount: { $sum: 1 },
          },
        },
      ]),

      Bill.aggregate([
        {
          $match: {
            balanceDue: { $gt: 0 },
          },
        },
        {
          $group: {
            _id: null,
            totalOutstanding: { $sum: "$balanceDue" },
            outstandingBillCount: { $sum: 1 },
          },
        },
      ]),

      Bill.aggregate([
        {
          $group: {
            _id: "$status",
            count: { $sum: 1 },
          },
        },
      ]),

      Payment.find({
        status: { $ne: "REVERSED" },
      })
        .populate("customer", "fullName mobile")
        .sort({ paymentDate: -1, createdAt: -1 })
        .limit(5)
        .lean(),
    ]);

    const paymentSummary = monthlyPayments[0] || {};
    const outstandingSummary = outstandingBills[0] || {};

    const billCounts = {
      unpaid: 0,
      partiallyPaid: 0,
      paid: 0,
    };

    for (const item of billStatusCounts) {
      if (item._id === "UNPAID") billCounts.unpaid = item.count;
      if (item._id === "PARTIALLY_PAID") {
        billCounts.partiallyPaid = item.count;
      }
      if (item._id === "PAID") billCounts.paid = item.count;
    }

    return res.status(200).json({
      success: true,
      data: {
        customers: {
          total: totalCustomers,
          active: activeCustomers,
          inactive: totalCustomers - activeCustomers,
        },
        milk: {
          today: todayMilk,
          currentMonth: monthlyMilk,
        },
        payments: {
          currentMonthCollected: Number(
            (paymentSummary.totalCollected || 0).toFixed(2)
          ),
          currentMonthPaymentCount: paymentSummary.paymentCount || 0,
        },
        bills: {
          totalOutstanding: Number(
            (outstandingSummary.totalOutstanding || 0).toFixed(2)
          ),
          outstandingCount: outstandingSummary.outstandingBillCount || 0,
          countsByStatus: billCounts,
        },
        recentPayments,
      },
    });
  } catch (error) {
    console.error("Admin dashboard summary error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to load Admin dashboard summary.",
    });
  }
};

// Customer dashboard summary.
export const getCustomerDashboardSummary = async (req, res) => {
  try {
    const customerId = req.user._id;

    const {
      todayStart,
      tomorrowStart,
      monthStart,
      nextMonthStart,
      month,
      year,
    } = getUtcDateRanges();

    const [
      todayMilk,
      monthlyMilk,
      outstandingBills,
      monthlyBill,
      account,
      recentBills,
      recentPayments,
    ] = await Promise.all([
      getMilkSummary({
        customer: customerId,
        deliveryDate: {
          $gte: todayStart,
          $lt: tomorrowStart,
        },
      }),

      getMilkSummary({
        customer: customerId,
        deliveryDate: {
          $gte: monthStart,
          $lt: nextMonthStart,
        },
      }),

      Bill.aggregate([
        {
          $match: {
            customer: new mongoose.Types.ObjectId(customerId),
            balanceDue: { $gt: 0 },
          },
        },
        {
          $group: {
            _id: null,
            totalOutstanding: { $sum: "$balanceDue" },
            outstandingBillCount: { $sum: 1 },
          },
        },
      ]),

      Bill.findOne({
        customer: customerId,
        billingMonth: month,
        billingYear: year,
      })
        .select(
          "periodStart milkCharges periodAmountDue totalPaid creditApplied balanceDue status"
        )
        .lean(),

      CustomerAccount.findOne({
        customer: customerId,
      })
        .select("availableCredit currency lastTransactionAt")
        .lean(),

      Bill.find({ customer: customerId })
        .sort({ periodStart: -1, createdAt: -1 })
        .limit(5)
        .select(
          "periodStart billingMonth billingYear milkCharges periodAmountDue openingBalanceSnapshot statementTotalDue totalPaid creditApplied balanceDue status"
        )
        .lean(),

      Payment.find({
        customer: customerId,
        status: { $ne: "REVERSED" },
      })
        .sort({ paymentDate: -1, createdAt: -1 })
        .limit(5)
        .select("amountReceived paymentDate paymentMethod status")
        .lean(),
    ]);

    const outstandingSummary = outstandingBills[0] || {};

    // Recalculate the current month's statement opening balance.
    const currentMonthBill = await addDynamicStatementValues(
      customerId,
      monthlyBill
    );

    // Recalculate opening balances for the five most recent statements.
    const dynamicRecentBills = await Promise.all(
      recentBills.map((bill) =>
        addDynamicStatementValues(customerId, bill)
      )
    );

    return res.status(200).json({
      success: true,
      data: {
        milk: {
          today: todayMilk,
          currentMonth: monthlyMilk,
        },
        bills: {
          currentMonth: currentMonthBill,
          totalOutstanding: Number(
            (outstandingSummary.totalOutstanding || 0).toFixed(2)
          ),
          outstandingCount: outstandingSummary.outstandingBillCount || 0,
          recent: dynamicRecentBills,
        },
        credit: {
          availableCredit: account?.availableCredit || 0,
          currency: account?.currency || "INR",
          lastTransactionAt: account?.lastTransactionAt || null,
        },
        recentPayments,
      },
    });
  } catch (error) {
    console.error("Customer dashboard summary error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to load customer dashboard summary.",
    });
  }
};
