
import mongoose from "mongoose";
import User from "../models/User.js";
import MilkEntry from "../models/MilkEntry.js";
import Bill from "../models/Bill.js";
import BillAdjustment from "../models/BillAdjustment.js";
import CustomerAccount from "../models/CustomerAccount.js";
import CustomerCreditTransaction from "../models/CustomerCreditTransaction.js";
import { notifyCustomer } from "../services/notificationService.js";
import { sendBillEmail } from "../services/emailService.js";
import { generateBillPdfBuffer } from "./pdfController.js";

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


const addDynamicStatementValues = async (bills) => {
  const billList = Array.isArray(bills) ? bills : [bills];
  const validBills = billList.filter(
    (bill) => bill && bill.periodStart && bill.customer
  );

  if (validBills.length === 0) return bills;

  const customerIds = [
    ...new Set(
      validBills.map((bill) =>
        String(bill.customer?._id || bill.customer)
      )
    ),
  ];

  const latestPeriodStart = new Date(
    Math.max(
      ...validBills.map((bill) =>
        new Date(bill.periodStart).getTime()
      )
    )
  );

  const earlierBills = await Bill.find({
    customer: { $in: customerIds },
    periodStart: { $lt: latestPeriodStart },
  })
    .select("customer periodStart balanceDue")
    .lean();

  for (const bill of validBills) {
    const customerId = String(bill.customer?._id || bill.customer);
    const billPeriodStart = new Date(bill.periodStart);

    const openingBalancePaise = earlierBills.reduce(
      (total, earlierBill) => {
        const sameCustomer =
          String(earlierBill.customer) === customerId;
        const isEarlier =
          new Date(earlierBill.periodStart) < billPeriodStart;

        if (!sameCustomer || !isEarlier) return total;

        return total + toPaise(earlierBill.balanceDue || 0);
      },
      0
    );

    bill.openingBalance = toRupees(openingBalancePaise);
    bill.statementTotalDue = toRupees(
      openingBalancePaise + toPaise(bill.periodAmountDue || 0)
    );
  }

  return bills;
};

// Apply available account credit to existing bills, oldest first.
// The caller must run this inside a MongoDB transaction.
const applyCreditToBills = async ({
  customerId,
  account,
  bills,
  adminId,
  session,
}) => {
  let remainingPaise = toPaise(account?.availableCredit || 0);
  const applications = [];

  if (remainingPaise <= 0) {
    return { remainingPaise: 0, applications };
  }

  for (const bill of bills) {
    if (remainingPaise <= 0) break;

    const balancePaise = toPaise(bill.balanceDue);
    if (balancePaise <= 0) continue;

    const appliedPaise = Math.min(remainingPaise, balancePaise);

    bill.creditApplied = toRupees(
      toPaise(bill.creditApplied || 0) + appliedPaise
    );

    await bill.save({ session });

    await CustomerCreditTransaction.create(
      [
        {
          customer: customerId,
          account: account._id,
          type: "DEBIT",
          source: "BILL_APPLICATION",
          amount: toRupees(appliedPaise),
          referenceBill: bill._id,
          description: "Customer credit applied to outstanding bill.",
          createdBy: adminId,
          transactionDate: new Date(),
        },
      ],
      { session }
    );

    applications.push({
      billId: bill._id,
      amount: toRupees(appliedPaise),
      remainingBillBalance: bill.balanceDue,
    });

    remainingPaise -= appliedPaise;
  }

  account.availableCredit = toRupees(remainingPaise);
  account.lastTransactionAt = new Date();

  await account.save({ session });

  return { remainingPaise, applications };
};

// Calculate all pending adjustments together.
// Credits are first offset against milk charges plus all debits.
// Any remaining credit is transferred to the customer account.
const calculateAdjustments = (
  adjustments,
  baseAmountPaise
) => {
  const totalCreditPaise = adjustments.reduce(
    (total, adjustment) =>
      adjustment.type === "CREDIT"
        ? total + toPaise(adjustment.amount)
        : total,
    0
  );

  const totalDebitPaise = adjustments.reduce(
    (total, adjustment) =>
      adjustment.type === "DEBIT"
        ? total + toPaise(adjustment.amount)
        : total,
    0
  );

  const availableForCreditPaise = Math.max(
    0,
    baseAmountPaise + totalDebitPaise
  );

  const totalAppliedCreditPaise = Math.min(
    totalCreditPaise,
    availableForCreditPaise
  );

  let remainingCreditToApplyPaise = totalAppliedCreditPaise;

  const snapshots = [];
  const creditRemainders = [];

  for (const adjustment of adjustments) {
    const adjustmentPaise = toPaise(adjustment.amount);

    let appliedPaise = adjustmentPaise;
    let remainderPaise = 0;

    if (adjustment.type === "CREDIT") {
      appliedPaise = Math.min(
        adjustmentPaise,
        remainingCreditToApplyPaise
      );

      remainderPaise = adjustmentPaise - appliedPaise;
      remainingCreditToApplyPaise -= appliedPaise;

      if (remainderPaise > 0) {
        creditRemainders.push({
          adjustmentId: adjustment._id,
          amountPaise: remainderPaise,
        });
      }
    }

    snapshots.push({
      adjustment,
      appliedPaise,
      remainderPaise,
      snapshot: {
        adjustment: adjustment._id,
        type: adjustment.type,
        amount: toRupees(appliedPaise),
        description: adjustment.reason,
      },
    });
  }

  const adjustmentTotalPaise =
    totalDebitPaise - totalAppliedCreditPaise;

  return {
    snapshots,
    creditRemainders,
    adjustmentTotalPaise,
  };
};

// Select only pending adjustments whose original paid bill belongs
// to a period strictly earlier than the bill currently being generated.
const getEligiblePendingAdjustments = async ({
  customerId,
  periodStart,
  session,
}) => {
  const pendingAdjustments = await BillAdjustment.find({
    customer: customerId,
    status: "PENDING",
  })
    .sort({ createdAt: 1, _id: 1 })
    .session(session);

  if (pendingAdjustments.length === 0) {
    return [];
  }

  const originalBillIds = pendingAdjustments.map(
    (adjustment) => adjustment.originalBill
  );

  const eligibleOriginalBills = await Bill.find({
    _id: { $in: originalBillIds },
    customer: customerId,
    periodStart: { $lt: periodStart },
  })
    .select("_id")
    .session(session);

  const eligibleBillIds = new Set(
    eligibleOriginalBills.map((bill) => bill._id.toString())
  );

  return pendingAdjustments.filter((adjustment) =>
    eligibleBillIds.has(adjustment.originalBill.toString())
  );
};

export const generateMonthlyBill = async (req, res) => {
  const { customerId, billingMonth, billingYear } = req.body;

  if (!mongoose.Types.ObjectId.isValid(customerId)) {
    return res.status(400).json({
      success: false,
      message: "A valid customer ID is required.",
    });
  }

  const month = Number(billingMonth);
  const year = Number(billingYear);

  if (!Number.isInteger(month) || month < 1 || month > 12) {
    return res.status(400).json({
      success: false,
      message: "Billing month must be between 1 and 12.",
    });
  }

  if (!Number.isInteger(year) || year < 2000 || year > 2100) {
    return res.status(400).json({
      success: false,
      message: "Enter a valid billing year.",
    });
  }

  const periodStart = new Date(Date.UTC(year, month - 1, 1));
  const periodEnd = new Date(Date.UTC(year, month, 1));

  const session = await mongoose.startSession();

  try {
    let generatedBill;
let creditSummary;
let billCreatedThisRequest = false;

await session.withTransaction(async () => {
  // Reset on transaction callback retries.
  billCreatedThisRequest = false;
      const customer = await User.findOne({
        _id: customerId,
        role: "CUSTOMER",
      }).session(session);

      if (!customer) {
        const error = new Error("Customer not found.");
        error.statusCode = 404;
        throw error;
      }

      const existingBill = await Bill.findOne({
        customer: customerId,
        billingMonth: month,
        billingYear: year,
      }).session(session);

      // REGENERATION: update the existing bill without changing its _id.
      if (existingBill) {
        const milkEntries = await MilkEntry.find({
          customer: customerId,
          deliveryDate: { $gte: periodStart, $lt: periodEnd },
          isDeleted: { $ne: true },
        })
          .sort({ deliveryDate: 1, session: 1 })
          .session(session);

        const milkEntrySnapshots = milkEntries.map((entry) => ({
          milkEntry: entry._id,
          deliveryDate: entry.deliveryDate,
          session: entry.session,
          quantity: entry.quantity,
          pricePerLitre: entry.pricePerLitre,
          amount: entry.amount,
        }));

        const milkChargesPaise = milkEntrySnapshots.reduce(
          (total, entry) => total + toPaise(entry.amount),
          0
        );

        // Only PENDING adjustments are processed during regeneration.
        // Previously applied adjustments are retained and never processed twice.
        const pendingAdjustments =
          await getEligiblePendingAdjustments({
            customerId,
            periodStart,
            session,
          });

        const existingNetAmountPaise =
          milkChargesPaise +
          toPaise(existingBill.adjustmentTotal || 0);

        const adjustmentResult = calculateAdjustments(
          pendingAdjustments,
          existingNetAmountPaise
        );

        const newAdjustmentSnapshots = adjustmentResult.snapshots.map(
          (item) => item.snapshot
        );

        const combinedAdjustmentTotalPaise =
          toPaise(existingBill.adjustmentTotal || 0) +
          adjustmentResult.adjustmentTotalPaise;

        const recalculatedNetPaise =
          milkChargesPaise + combinedAdjustmentTotalPaise;

        const recalculatedPeriodAmountPaise = Math.max(
          0,
          recalculatedNetPaise
        );

        const alreadyAllocatedPaise =
          toPaise(existingBill.totalPaid || 0) +
          toPaise(existingBill.creditApplied || 0);

        // Never allow a regenerated bill to become smaller than its
        // existing payment and credit allocations.
        if (recalculatedPeriodAmountPaise < alreadyAllocatedPaise) {
          const error = new Error(
            "Bill regeneration was blocked because the recalculated amount is less than payments and credits already allocated. Review the milk entries or financial allocations before retrying."
          );
          error.statusCode = 409;
          throw error;
        }

        let account = await CustomerAccount.findOne({
          customer: customerId,
        }).session(session);

        if (!account && adjustmentResult.creditRemainders.length > 0) {
          [account] = await CustomerAccount.create(
            [
              {
                customer: customerId,
                availableCredit: 0,
                currency: "INR",
              },
            ],
            { session }
          );
        }

        // Process newly pending adjustments exactly once.
        for (const item of adjustmentResult.snapshots) {
          const adjustment = item.adjustment;

          adjustment.appliedToBill = existingBill._id;
          adjustment.appliedAmount = toRupees(item.appliedPaise);
          adjustment.creditRemainder = toRupees(item.remainderPaise);
          adjustment.status = "APPLIED";
          adjustment.appliedBy = req.user._id;
          adjustment.appliedAt = new Date();

          await adjustment.save({ session });
        }

        // Transfer only the excess credit from newly processed adjustments.
        if (adjustmentResult.creditRemainders.length > 0) {
          const remainderPaise =
            adjustmentResult.creditRemainders.reduce(
              (total, item) => total + item.amountPaise,
              0
            );

          account.availableCredit = toRupees(
            toPaise(account.availableCredit || 0) + remainderPaise
          );

          account.lastTransactionAt = new Date();
          await account.save({ session });

          for (const item of adjustmentResult.creditRemainders) {
            await CustomerCreditTransaction.create(
              [
                {
                  customer: customerId,
                  account: account._id,
                  type: "CREDIT",
                  source: "BILL_ADJUSTMENT",
                  amount: toRupees(item.amountPaise),
                  referenceAdjustment: item.adjustmentId,
                  description:
                    "Excess credit adjustment transferred to customer account.",
                  createdBy: req.user._id,
                  transactionDate: new Date(),
                },
              ],
              { session }
            );
          }
        }

        existingBill.periodStart = periodStart;
        existingBill.periodEnd = periodEnd;
        existingBill.milkEntries = milkEntrySnapshots;

        existingBill.adjustments = [
          ...(existingBill.adjustments || []),
          ...newAdjustmentSnapshots,
        ];

        existingBill.adjustmentTotal = toRupees(
          combinedAdjustmentTotalPaise
        );

        // Preserve the bill ID, opening balance, payment total and
        // already-applied credit.
        existingBill.generatedBy = req.user._id;
        existingBill.generatedAt = new Date();

        await existingBill.save({ session });

        // Apply currently available account credit to this bill only.
        // Do not rerun FIFO against older bills during regeneration.
        let newBillCreditApplied = 0;

        if (
          account &&
          toPaise(account.availableCredit) > 0 &&
          toPaise(existingBill.balanceDue) > 0
        ) {
          const appliedPaise = Math.min(
            toPaise(account.availableCredit),
            toPaise(existingBill.balanceDue)
          );

          existingBill.creditApplied = toRupees(
            toPaise(existingBill.creditApplied || 0) + appliedPaise
          );

          account.availableCredit = toRupees(
            toPaise(account.availableCredit) - appliedPaise
          );

          account.lastTransactionAt = new Date();

          await existingBill.save({ session });
          await account.save({ session });

          await CustomerCreditTransaction.create(
            [
              {
                customer: customerId,
                account: account._id,
                type: "DEBIT",
                source: "BILL_APPLICATION",
                amount: toRupees(appliedPaise),
                referenceBill: existingBill._id,
                description:
                  "Customer credit applied to regenerated monthly bill.",
                createdBy: req.user._id,
                transactionDate: new Date(),
              },
            ],
            { session }
          );

          newBillCreditApplied = toRupees(appliedPaise);
        }

        generatedBill = existingBill;

        creditSummary = {
          previousBillApplications: [],
          newBillCreditApplied,
          remainingCredit: account?.availableCredit || 0,
        };

        return;
      }

      // FIRST GENERATION
      const milkEntries = await MilkEntry.find({
        customer: customerId,
        deliveryDate: {
          $gte: periodStart,
          $lt: periodEnd,
        },
        isDeleted: { $ne: true },
      })
        .sort({ deliveryDate: 1, session: 1 })
        .session(session);

      const milkEntrySnapshots = milkEntries.map((entry) => ({
        milkEntry: entry._id,
        deliveryDate: entry.deliveryDate,
        session: entry.session,
        quantity: entry.quantity,
        pricePerLitre: entry.pricePerLitre,
        amount: entry.amount,
      }));

      const milkChargesPaise = milkEntrySnapshots.reduce(
        (total, entry) => total + toPaise(entry.amount),
        0
      );

      const pendingAdjustments =
        await getEligiblePendingAdjustments({
          customerId,
          periodStart,
          session,
        });

      const adjustmentResult = calculateAdjustments(
        pendingAdjustments,
        milkChargesPaise
      );

      const {
        snapshots,
        creditRemainders,
        adjustmentTotalPaise,
      } = adjustmentResult;

      const billAdjustmentSnapshots = snapshots.map(
        (item) => item.snapshot
      );

      // Do not mark adjustments APPLIED until the target bill exists.
      // The adjustment and bill are saved in the same transaction.
      let account = await CustomerAccount.findOne({
        customer: customerId,
      }).session(session);

      if (!account && creditRemainders.length > 0) {
        [account] = await CustomerAccount.create(
          [
            {
              customer: customerId,
              availableCredit: 0,
              currency: "INR",
            },
          ],
          { session }
        );
      }

      if (creditRemainders.length > 0) {
        const totalAdjustmentCreditPaise =
          creditRemainders.reduce(
            (total, item) => total + item.amountPaise,
            0
          );

        account.availableCredit = toRupees(
          toPaise(account.availableCredit) +
            totalAdjustmentCreditPaise
        );

        account.lastTransactionAt = new Date();
        await account.save({ session });

        for (const item of creditRemainders) {
          await CustomerCreditTransaction.create(
            [
              {
                customer: customerId,
                account: account._id,
                type: "CREDIT",
                source: "BILL_ADJUSTMENT",
                amount: toRupees(item.amountPaise),
                referenceAdjustment: item.adjustmentId,
                description:
                  "Excess credit adjustment transferred to customer account.",
                createdBy: req.user._id,
                transactionDate: new Date(),
              },
            ],
            { session }
          );
        }
      }

      // On first generation, apply available credit to older bills first.
      const previousBills = await Bill.find({
        customer: customerId,
        periodStart: { $lt: periodStart },
        balanceDue: { $gt: 0 },
      })
        .sort({ periodStart: 1, createdAt: 1, _id: 1 })
        .session(session);

      let previousBillApplications = [];

      if (account && toPaise(account.availableCredit) > 0) {
        const applicationResult = await applyCreditToBills({
          customerId,
          account,
          bills: previousBills,
          adminId: req.user._id,
          session,
        });

        previousBillApplications = applicationResult.applications;
      }

      const refreshedPreviousBills = await Bill.find({
        customer: customerId,
        periodStart: { $lt: periodStart },
      }).session(session);

      const openingBalanceSnapshot = toRupees(
        refreshedPreviousBills.reduce(
          (total, bill) => total + toPaise(bill.balanceDue),
          0
        )
      );

      const [bill] = await Bill.create(
        [
          {
            customer: customerId,
            billingMonth: month,
            billingYear: year,
            periodStart,
            periodEnd,
            milkEntries: milkEntrySnapshots,
            openingBalanceSnapshot,
            adjustments: billAdjustmentSnapshots,
            adjustmentTotal: toRupees(adjustmentTotalPaise),
            generatedBy: req.user._id,
            generatedAt: new Date(),
          },
        ],
        { session }
      );
      billCreatedThisRequest = true;
      // Link and apply adjustments only after the bill has been created.
      for (const item of snapshots) {
        const adjustment = item.adjustment;

        adjustment.appliedToBill = bill._id;
        adjustment.appliedAmount = toRupees(item.appliedPaise);
        adjustment.creditRemainder = toRupees(item.remainderPaise);
        adjustment.status = "APPLIED";
        adjustment.appliedBy = req.user._id;
        adjustment.appliedAt = new Date();

        await adjustment.save({ session });
      }

      let newBillCreditApplied = 0;

      if (
        account &&
        toPaise(account.availableCredit) > 0 &&
        toPaise(bill.balanceDue) > 0
      ) {
        const availablePaise = toPaise(account.availableCredit);
        const billBalancePaise = toPaise(bill.balanceDue);

        const appliedPaise = Math.min(
          availablePaise,
          billBalancePaise
        );

        bill.creditApplied = toRupees(
          toPaise(bill.creditApplied || 0) + appliedPaise
        );

        account.availableCredit = toRupees(
          availablePaise - appliedPaise
        );

        account.lastTransactionAt = new Date();

        await bill.save({ session });
        await account.save({ session });

        await CustomerCreditTransaction.create(
          [
            {
              customer: customerId,
              account: account._id,
              type: "DEBIT",
              source: "BILL_APPLICATION",
              amount: toRupees(appliedPaise),
              referenceBill: bill._id,
              description:
                "Customer credit applied to newly generated monthly bill.",
              createdBy: req.user._id,
              transactionDate: new Date(),
            },
          ],
          { session }
        );

        newBillCreditApplied = toRupees(appliedPaise);
      }

      creditSummary = {
        previousBillApplications,
        newBillCreditApplied,
        remainingCredit: account?.availableCredit || 0,
      };

      generatedBill = bill;
    });

    await notifyCustomer(customerId, {
      type: "BILL_GENERATED",
      title: "Monthly bill available",
      message: `Your ${generatedBill.billingMonth}/${generatedBill.billingYear} bill has been generated or updated. Amount due: Rs. ${Number(generatedBill.statementTotalDue || generatedBill.periodAmountDue || 0).toFixed(2)}.`,
      metadata: { billId: String(generatedBill._id), billingMonth: generatedBill.billingMonth, billingYear: generatedBill.billingYear },
    });

    // Send the detailed bill PDF after the database transaction commits.
    // Email failure must never undo successful bill generation.
    if (billCreatedThisRequest) {
    try {
      const { buffer, filename } = await generateBillPdfBuffer(
        generatedBill._id,
        customerId
      );

      const frontendUrl = (
        process.env.CLIENT_URL || "http://localhost:5173"
      ).replace(/\/+$/, "");

      await sendBillEmail({
        userId: customerId,
        bill: generatedBill,
        pdfBuffer: buffer,
        pdfFilename: filename,
        billUrl: `${frontendUrl}/customer/bills`,
      });
    } catch (emailError) {
      console.error(
        "Generated bill email delivery failed:",
        emailError.message
      );
    }}

    return res.status(201).json({
      success: true,
      message: "Monthly bill generated or regenerated successfully.",
      data: {
        bill: generatedBill,
        creditSummary,
      },
    });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "A bill already exists for this customer and billing period.",
      });
    }

    console.error("Generate monthly bill error:", error);

    return res.status(error.statusCode || 500).json({
      success: false,
      message: error.message || "Failed to generate monthly bill.",
    });
  } finally {
    await session.endSession();
  }
};

// Admin: list bills with optional filters and pagination.
export const getAllBills = async (req, res) => {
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

    if (req.query.billingMonth !== undefined) {
      const month = Number(req.query.billingMonth);

      if (!Number.isInteger(month) || month < 1 || month > 12) {
        return res.status(400).json({
          success: false,
          message: "Billing month must be between 1 and 12.",
        });
      }

      filter.billingMonth = month;
    }

    if (req.query.billingYear !== undefined) {
      const year = Number(req.query.billingYear);

      if (!Number.isInteger(year) || year < 2000 || year > 2100) {
        return res.status(400).json({
          success: false,
          message: "Invalid billing year.",
        });
      }

      filter.billingYear = year;
    }

    if (req.query.status) {
      const allowedStatuses = ["UNPAID", "PARTIALLY_PAID", "PAID"];

      if (!allowedStatuses.includes(req.query.status)) {
        return res.status(400).json({
          success: false,
          message: "Invalid bill status.",
        });
      }

      filter.status = req.query.status;
    }

    const [bills, total] = await Promise.all([
      Bill.find(filter)
        .populate("customer", "fullName mobile")
        .populate("generatedBy", "fullName")
        .sort({ periodStart: -1, createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      Bill.countDocuments(filter),
    ]);

    await addDynamicStatementValues(bills);

    return res.status(200).json({
      success: true,
      data: {
        bills,
        pagination: {
          total,
          page,
          limit,
          totalPages: Math.ceil(total / limit),
        },
      },
    });
  } catch (error) {
    console.error("Get all bills error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve bills.",
    });
  }
};

// Admin: view any bill by ID.
export const getBillById = async (req, res) => {
  try {
    const { billId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(billId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid bill ID.",
      });
    }

    const bill = await Bill.findById(billId)
      .populate("customer", "fullName mobile")
      .populate("generatedBy", "fullName")
      .populate("milkEntries.milkEntry")
      .populate("adjustments.adjustment")
      .lean();

    if (!bill) {
      return res.status(404).json({
        success: false,
        message: "Bill not found.",
      });
    }

    await addDynamicStatementValues([bill]);

    return res.status(200).json({
      success: true,
      data: { bill },
    });
  } catch (error) {
    console.error("Get bill details error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve bill details.",
    });
  }
};

// Customer: list only their own bills.
export const getMyBills = async (req, res) => {
  try {
    const { page, limit, skip } = getPagination(req.query);
    const filter = { customer: req.user._id };

    if (req.query.billingMonth !== undefined) {
      const month = Number(req.query.billingMonth);

      if (!Number.isInteger(month) || month < 1 || month > 12) {
        return res.status(400).json({
          success: false,
          message: "Billing month must be between 1 and 12.",
        });
      }

      filter.billingMonth = month;
    }

    if (req.query.billingYear !== undefined) {
      const year = Number(req.query.billingYear);

      if (!Number.isInteger(year) || year < 2000 || year > 2100) {
        return res.status(400).json({
          success: false,
          message: "Invalid billing year.",
        });
      }

      filter.billingYear = year;
    }

    const [bills, total] = await Promise.all([
      Bill.find(filter)
        .sort({ periodStart: -1, createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      Bill.countDocuments(filter),
    ]);

    await addDynamicStatementValues(bills);

    return res.status(200).json({
      success: true,
      data: {
        bills,
        pagination: {
          total,
          page,
          limit,
          totalPages: Math.ceil(total / limit),
        },
      },
    });
  } catch (error) {
    console.error("Get my bills error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve your bills.",
    });
  }
};

// Customer: view only their own bill.
export const getMyBillById = async (req, res) => {
  try {
    const { billId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(billId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid bill ID.",
      });
    }

    const bill = await Bill.findOne({
      _id: billId,
      customer: req.user._id,
    }).lean();

    if (!bill) {
      return res.status(404).json({
        success: false,
        message: "Bill not found.",
      });
    }

    await addDynamicStatementValues([bill]);

    return res.status(200).json({
      success: true,
      data: { bill },
    });
  } catch (error) {
    console.error("Get my bill details error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve your bill.",
    });
  }
};
