
import mongoose from "mongoose";
import User from "../models/User.js";
import Bill from "../models/Bill.js";
import Payment from "../models/Payment.js";
import CustomerAccount from "../models/CustomerAccount.js";
import CustomerCreditTransaction from "../models/CustomerCreditTransaction.js";
import { notifyCustomer } from "../services/notificationService.js";
import { sendPaymentReceiptEmail } from "../services/emailService.js";
import { generatePaymentReceiptPdfBuffer } from "./pdfController.js";

const toPaise = (rupees) => Math.round(Number(rupees) * 100);
const toRupees = (paise) => Number((paise / 100).toFixed(2));

const isSamePaymentRequest = (
  payment,
  { customerId, amount, paymentMethod, paymentDate, receiptReference, notes }
) => {
  const sameCore =
    payment.customer.toString() === customerId &&
    toPaise(payment.amountReceived) === toPaise(amount) &&
    payment.paymentMethod === paymentMethod;

  const sameDate =
    paymentDate === undefined ||
    new Date(payment.paymentDate).getTime() ===
      new Date(paymentDate).getTime();

  const sameReceipt =
    (payment.receiptReference || "") ===
    (typeof receiptReference === "string" ? receiptReference.trim() : "");

  const sameNotes =
    (payment.notes || "") ===
    (typeof notes === "string" ? notes.trim() : "");

  return sameCore && sameDate && sameReceipt && sameNotes;
};

// Validate precision before converting to paise.
// A rounded value must not make an invalid decimal amount appear valid.
const isValidPaymentAmount = (amount) => {
  if (!Number.isFinite(amount) || amount <= 0) {
    return false;
  }

  const paise = amount * 100;
  const roundedPaise = Math.round(paise);

  return (
    Number.isSafeInteger(roundedPaise) &&
    Math.abs(paise - roundedPaise) < 1e-7
  );
};

export const recordPayment = async (req, res) => {
  const {
    customerId,
    amountReceived,
    paymentDate,
    paymentMethod,
    receiptReference,
    notes,
  } = req.body;

  const idempotencyKey =
    req.get("Idempotency-Key") || req.body.idempotencyKey;

  if (!mongoose.Types.ObjectId.isValid(customerId)) {
    return res.status(400).json({
      success: false,
      message: "A valid customer ID is required.",
    });
  }

  if (
    typeof idempotencyKey !== "string" ||
    !idempotencyKey.trim() ||
    idempotencyKey.trim().length > 128
  ) {
    return res.status(400).json({
      success: false,
      message: "A unique Idempotency-Key header is required for each new payment.",
    });
  }

  const key = idempotencyKey.trim();
  const amount = Number(amountReceived);

  if (!isValidPaymentAmount(amount)) {
    return res.status(400).json({
      success: false,
      message: "Payment amount must be positive with at most two decimal places.",
    });
  }

  const allowedMethods = [
    "CASH",
    "UPI",
    "BANK_TRANSFER",
    "CHEQUE",
    "OTHER",
  ];

  if (!allowedMethods.includes(paymentMethod)) {
    return res.status(400).json({
      success: false,
      message: "Select a valid payment method.",
    });
  }

  let parsedPaymentDate = new Date();

  if (paymentDate !== undefined) {
    parsedPaymentDate = new Date(paymentDate);

    if (Number.isNaN(parsedPaymentDate.getTime())) {
      return res.status(400).json({
        success: false,
        message: "Enter a valid payment date.",
      });
    }

    if (parsedPaymentDate > new Date()) {
      return res.status(400).json({
        success: false,
        message: "Payment date cannot be in the future.",
      });
    }
  }

  if (
    receiptReference !== undefined &&
    (typeof receiptReference !== "string" || receiptReference.length > 100)
  ) {
    return res.status(400).json({
      success: false,
      message: "Receipt reference must be 100 characters or fewer.",
    });
  }

  if (
    notes !== undefined &&
    (typeof notes !== "string" || notes.length > 500)
  ) {
    return res.status(400).json({
      success: false,
      message: "Notes must be 500 characters or fewer.",
    });
  }

  // A retry with the same key must never create a second payment.
  const existingPayment = await Payment.findOne({
    idempotencyKey: key,
  });

  if (existingPayment) {
    const sameRequest = isSamePaymentRequest(existingPayment, {
      customerId, amount, paymentMethod, paymentDate, receiptReference, notes,
    });

    if (!sameRequest) {
      return res.status(409).json({
        success: false,
        message: "This Idempotency-Key was already used for a different payment.",
      });
    }

    return res.status(200).json({
      success: true,
      replayed: true,
      message: "This payment was already recorded. Existing payment returned.",
      data: {
        payment: existingPayment,
      },
    });
  }

  const session = await mongoose.startSession();

  try {
    let result;

    await session.withTransaction(async () => {
      const duplicate = await Payment.findOne({
        idempotencyKey: key,
      }).session(session);

      if (duplicate) {
        const sameRequest = isSamePaymentRequest(duplicate, {
          customerId, amount, paymentMethod, paymentDate, receiptReference, notes,
        });

        if (!sameRequest) {
          const error = new Error(
            "This Idempotency-Key was already used for a different payment."
          );
          error.statusCode = 409;
          throw error;
        }

        result = {
          payment: duplicate,
          allocations: duplicate.allocations,
          unallocatedAmount: duplicate.unallocatedAmount,
          replayed: true,
        };

        return;
      }

      const customer = await User.findOne({
        _id: customerId,
        role: "CUSTOMER",
      }).session(session);

      if (!customer) {
        const error = new Error("Customer not found.");
        error.statusCode = 404;
        throw error;
      }

      const outstandingBills = await Bill.find({
        customer: customerId,
        balanceDue: { $gt: 0 },
      })
        .sort({ periodStart: 1, createdAt: 1, _id: 1 })
        .session(session);

      let remainingPaise = toPaise(amount);
      const allocations = [];

      for (const bill of outstandingBills) {
        if (remainingPaise <= 0) break;

        const billBalancePaise = toPaise(bill.balanceDue);
        const allocationPaise = Math.min(
          remainingPaise,
          billBalancePaise
        );

        if (allocationPaise <= 0) continue;

        bill.totalPaid = toRupees(
          toPaise(bill.totalPaid || 0) + allocationPaise
        );

        await bill.save({ session });

        allocations.push({
          bill: bill._id,
          amount: toRupees(allocationPaise),
        });

        remainingPaise -= allocationPaise;
      }

      const [payment] = await Payment.create(
        [
          {
            customer: customerId,
            amountReceived: amount,
            paymentDate: parsedPaymentDate,
            paymentMethod,
            receiptReference: receiptReference || "",
            notes: notes || "",
            idempotencyKey: key,
            allocations,
            unallocatedAmount: toRupees(remainingPaise),
            recordedBy: req.user._id,
          },
        ],
        { session }
      );

      let updatedAccount = null;

      if (remainingPaise > 0) {
        let account = await CustomerAccount.findOne({
          customer: customerId,
        }).session(session);

        if (!account) {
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

        account.availableCredit = toRupees(
          toPaise(account.availableCredit || 0) + remainingPaise
        );
        account.lastTransactionAt = parsedPaymentDate;

        await account.save({ session });

        await CustomerCreditTransaction.create(
          [
            {
              customer: customerId,
              account: account._id,
              type: "CREDIT",
              source: "PAYMENT_OVERPAYMENT",
              amount: toRupees(remainingPaise),
              referencePayment: payment._id,
              description: "Excess payment retained as customer credit.",
              createdBy: req.user._id,
              transactionDate: parsedPaymentDate,
            },
          ],
          { session }
        );

        updatedAccount = account;
      }

      result = {
        payment,
        allocations,
        unallocatedAmount: toRupees(remainingPaise),
        account: updatedAccount,
        replayed: false,
      };
    });

    if (!result.replayed) {
      await notifyCustomer(customerId, {
        type: "PAYMENT_RECORDED",
        title: "Payment received",
        message: `Your payment of Rs. ${Number(result.payment.amountReceived || amount).toFixed(2)} has been recorded.`,
        metadata: { paymentId: String(result.payment._id) },
      });

      // Generate and email the receipt only for a newly recorded payment.
      // Never send another receipt email for an idempotent replay.
      try {
        const { buffer, filename } = await generatePaymentReceiptPdfBuffer(
          result.payment._id,
          customerId
        );

        const frontendUrl = (
          process.env.CLIENT_URL || "http://localhost:5173"
        ).replace(/\/+$/, "");

        await sendPaymentReceiptEmail({
          userId: customerId,
          payment: result.payment,
          pdfBuffer: buffer,
          pdfFilename: filename,
          receiptUrl: `${frontendUrl}/customer/payments`,
        });
      } catch (emailError) {
        console.error(
          "Payment receipt email delivery failed:",
          emailError.message
        );
      }
    }

    return res.status(result.replayed ? 200 : 201).json({
      success: true,
      replayed: result.replayed,
      message: result.replayed
        ? "Existing payment returned."
        : "Payment recorded successfully.",
      data: result,
    });
  } catch (error) {
    if (error.code === 11000) {
  const duplicate = await Payment.findOne({
    idempotencyKey: key,
  });

  if (duplicate) {
    const sameRequest = isSamePaymentRequest(duplicate, {
      customerId, amount, paymentMethod, paymentDate, receiptReference, notes,
    });

    if (!sameRequest) {
      return res.status(409).json({
        success: false,
        message:
          "This Idempotency-Key was already used for a different payment.",
      });
    }

    return res.status(200).json({
      success: true,
      replayed: true,
      message: "This payment was already recorded.",
      data: { payment: duplicate },
    });
  }
}

    console.error("Record payment error:", error);

    return res.status(error.statusCode || 500).json({
      success: false,
      message: error.message || "Failed to record payment.",
    });
  } finally {
    await session.endSession();
  }
};

// Reverse a payment and restore its bill allocations.
export const reversePayment = async (req, res) => {
  const { paymentId } = req.params;
  const { reason } = req.body;

  if (!mongoose.Types.ObjectId.isValid(paymentId)) {
    return res.status(400).json({
      success: false,
      message: "Invalid payment ID.",
    });
  }

  if (
    typeof reason !== "string" ||
    reason.trim().length < 3 ||
    reason.trim().length > 500
  ) {
    return res.status(400).json({
      success: false,
      message: "A reversal reason between 3 and 500 characters is required.",
    });
  }

  const session = await mongoose.startSession();

  try {
    let reversedPayment;

    await session.withTransaction(async () => {
      const payment = await Payment.findById(paymentId).session(session);

      if (!payment) {
        const error = new Error("Payment not found.");
        error.statusCode = 404;
        throw error;
      }

      if (payment.status === "REVERSED") {
        const error = new Error("This payment has already been reversed.");
        error.statusCode = 409;
        throw error;
      }

      // Only the latest recorded active payment can be reversed.
      const latestActivePayment = await Payment.findOne({
        customer: payment.customer,
        status: "ACTIVE",
      })
        .sort({ createdAt: -1, _id: -1 })
        .session(session);

      if (
        !latestActivePayment ||
        latestActivePayment._id.toString() !== payment._id.toString()
      ) {
        const error = new Error(
          "Only the latest active payment can be reversed. Reverse newer payments first."
        );
        error.statusCode = 409;
        throw error;
      }

      if (toPaise(payment.unallocatedAmount) > 0) {
        const error = new Error(
          "This payment created customer credit. Reversal is blocked until credit reversal is supported."
        );
        error.statusCode = 409;
        throw error;
      }

      for (const allocation of payment.allocations) {
        const bill = await Bill.findById(allocation.bill).session(session);

        if (!bill) {
          const error = new Error(
            "An allocated bill could not be found. Payment reversal was cancelled."
          );
          error.statusCode = 409;
          throw error;
        }

        const allocatedPaise = toPaise(allocation.amount);
        const totalPaidPaise = toPaise(bill.totalPaid);

        if (totalPaidPaise < allocatedPaise) {
          const error = new Error(
            "Bill payment totals are inconsistent. Payment reversal was cancelled."
          );
          error.statusCode = 409;
          throw error;
        }

        bill.totalPaid = toRupees(totalPaidPaise - allocatedPaise);

        await bill.save({ session });
      }

      payment.status = "REVERSED";
      payment.reversalReason = reason.trim();
      payment.reversedBy = req.user._id;
      payment.reversedAt = new Date();

      await payment.save({ session });

      reversedPayment = payment;
    });

    await notifyCustomer(reversedPayment.customer, {
      type: "PAYMENT_REVERSED",
      title: "Payment reversed",
      message: `A payment of Rs. ${Number(reversedPayment.amountReceived || 0).toFixed(2)} was reversed.`,
      metadata: { paymentId: String(reversedPayment._id), reason: reversedPayment.reversalReason },
    });

    return res.status(200).json({
      success: true,
      message: "Payment reversed successfully.",
      data: {
        payment: reversedPayment,
      },
    });
  } catch (error) {
    console.error("Reverse payment error:", error);

    return res.status(error.statusCode || 500).json({
      success: false,
      message: error.message || "Failed to reverse payment.",
    });
  } finally {
    await session.endSession();
  }
};
