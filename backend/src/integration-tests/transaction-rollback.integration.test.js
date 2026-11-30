
import mongoose from "mongoose";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import User from "../models/User.js";
import Bill from "../models/Bill.js";
import Payment from "../models/Payment.js";
import BillAdjustment from "../models/BillAdjustment.js";
import CustomerAccount from "../models/CustomerAccount.js";
import CustomerCreditTransaction from "../models/CustomerCreditTransaction.js";

import { recordPayment } from "../controllers/paymentController.js";
import { applyBillAdjustment } from "../controllers/billAdjustmentController.js";

const TEST_DATABASE_NAME = "raithu_palu_test";

let admin;
let customer;

const createResponse = () => ({
  statusCode: 200,
  body: null,

  status(code) {
    this.statusCode = code;
    return this;
  },

  json(data) {
    this.body = data;
    return this;
  },
});

const invokeController = async (controller, request) => {
  const response = createResponse();
  await controller(request, response);
  return response;
};

const createTestUsers = async () => {
  const suffix = `${Date.now()}${Math.floor(Math.random() * 10000)}`;

  admin = await User.create({
    fullName: "Rollback Test Admin",
    mobile: `7${suffix.slice(-9)}`,
    password: "TestAdmin@123",
    role: "ADMIN",
    status: "ACTIVE",
  });

  customer = await User.create({
    fullName: "Rollback Test Customer",
    mobile: `8${suffix.slice(-9)}`,
    password: "TestCustomer@123",
    role: "CUSTOMER",
    status: "ACTIVE",
  });
};

const createBill = async ({
  month,
  year,
  amount,
  totalPaid = 0,
}) => {
  const periodStart = new Date(Date.UTC(year, month - 1, 1));
  const periodEnd = new Date(Date.UTC(year, month, 1));

  return Bill.create({
    customer: customer._id,
    billingMonth: month,
    billingYear: year,
    periodStart,
    periodEnd,

    milkEntries: [
      {
        milkEntry: new mongoose.Types.ObjectId(),
        deliveryDate: periodStart,
        session: "MORNING",
        quantity: 1,
        pricePerLitre: amount,
        amount,
      },
    ],

    totalPaid,
    creditApplied: 0,
    generatedBy: admin._id,
  });
};

beforeAll(async () => {
  const uri = process.env.MONGODB_TEST_URI;

  if (!uri) {
    throw new Error("MONGODB_TEST_URI is missing.");
  }

  const parsedUri = new URL(uri);
  const databaseName = decodeURIComponent(
    parsedUri.pathname.replace(/^\/+/, "")
  );

  if (databaseName !== TEST_DATABASE_NAME) {
    throw new Error(
      `Unsafe test database "${databaseName}". ` +
        `Expected "${TEST_DATABASE_NAME}".`
    );
  }

  await mongoose.connect(uri, {
    serverSelectionTimeoutMS: 10000,
  });

  const hello = await mongoose.connection.db.admin().command({
    hello: 1,
  });

  if (!hello.setName && hello.msg !== "isdbgrid") {
    throw new Error(
      "MongoDB transactions require a replica set or supported sharded cluster."
    );
  }

  await Promise.all([
    User.createIndexes(),
    Bill.createIndexes(),
    Payment.createIndexes(),
    BillAdjustment.createIndexes(),
    CustomerAccount.createIndexes(),
    CustomerCreditTransaction.createIndexes(),
  ]);
}, 30000);

beforeEach(async () => {
  await createTestUsers();
});

afterEach(async () => {
  vi.restoreAllMocks();

  if (!customer?._id) return;

  await Promise.all([
    Payment.deleteMany({
      customer: customer._id,
    }),

    BillAdjustment.deleteMany({
      customer: customer._id,
    }),

    CustomerCreditTransaction.deleteMany({
      customer: customer._id,
    }),

    CustomerAccount.deleteMany({
      customer: customer._id,
    }),

    Bill.deleteMany({
      customer: customer._id,
    }),

    User.deleteMany({
      _id: {
        $in: [admin._id, customer._id],
      },
    }),
  ]);

  admin = null;
  customer = null;
});

afterAll(async () => {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
}, 30000);

describe("MongoDB transaction rollback integration tests", () => {
  it("rolls back bill allocation, payment and account when payment ledger creation fails", async () => {
    const bill = await createBill({
      month: 1,
      year: 2026,
      amount: 100,
    });

    // The payment of ₹150 pays the ₹100 bill and creates ₹50 credit.
    // The injected failure occurs when the credit ledger is created.
    vi.spyOn(CustomerCreditTransaction, "create")
      .mockRejectedValueOnce(
        new Error("Injected payment ledger failure")
      );

    const response = await invokeController(recordPayment, {
      body: {
        customerId: customer._id.toString(),
        amountReceived: 150,
        paymentDate: new Date("2026-11-01T00:00:00.000Z"),
        paymentMethod: "CASH",
      },

      user: {
        _id: admin._id,
      },

      get(headerName) {
        if (headerName.toLowerCase() === "idempotency-key") {
          return `rollback-payment-${Date.now()}`;
        }

        return undefined;
      },
    });

    expect(response.statusCode).toBe(500);
    expect(response.body.success).toBe(false);

    // The bill allocation must be rolled back.
    const savedBill = await Bill.findById(bill._id);

    expect(savedBill.totalPaid).toBe(0);
    expect(savedBill.balanceDue).toBe(100);
    expect(savedBill.status).toBe("UNPAID");

    // The payment record must not survive.
    const paymentCount = await Payment.countDocuments({
      customer: customer._id,
    });

    expect(paymentCount).toBe(0);

    // The customer account must not survive.
    const account = await CustomerAccount.findOne({
      customer: customer._id,
    });

    expect(account).toBeNull();

    // The failed ledger operation must leave no partial record.
    const ledgerCount = await CustomerCreditTransaction.countDocuments({
      customer: customer._id,
    });

    expect(ledgerCount).toBe(0);
  });

  it("rolls back target bill, adjustment and account when adjustment ledger creation fails", async () => {
    const originalBill = await createBill({
      month: 2,
      year: 2026,
      amount: 100,
      totalPaid: 100,
    });

    const targetBill = await createBill({
      month: 3,
      year: 2026,
      amount: 100,
    });

    const adjustment = await BillAdjustment.create({
      customer: customer._id,
      originalBill: originalBill._id,
      type: "CREDIT",
      amount: 150,
      reason: "Rollback integration test adjustment",
      status: "PENDING",
      createdBy: admin._id,
    });

    // ₹100 reduces the target bill to zero.
    // The remaining ₹50 creates customer account credit.
    // Fail at the ledger insertion after the bill/account updates.
    vi.spyOn(CustomerCreditTransaction, "create")
      .mockRejectedValueOnce(
        new Error("Injected adjustment ledger failure")
      );

    const response = await invokeController(applyBillAdjustment, {
      params: {
        adjustmentId: adjustment._id.toString(),
      },

      body: {
        targetBillId: targetBill._id.toString(),
      },

      user: {
        _id: admin._id,
      },
    });

    expect(response.statusCode).toBe(500);
    expect(response.body.success).toBe(false);

    // The target bill must return to its original state.
    const savedTargetBill = await Bill.findById(targetBill._id);

    expect(savedTargetBill.adjustmentTotal).toBe(0);
    expect(savedTargetBill.balanceDue).toBe(100);
    expect(savedTargetBill.status).toBe("UNPAID");
    expect(savedTargetBill.adjustments).toHaveLength(0);

    // The adjustment must remain pending and unapplied.
    const savedAdjustment = await BillAdjustment.findById(
      adjustment._id
    );

    expect(savedAdjustment.status).toBe("PENDING");
    expect(savedAdjustment.appliedToBill).toBeNull();
    expect(savedAdjustment.appliedAmount).toBe(0);
    expect(savedAdjustment.creditRemainder).toBe(0);

    // The account created inside the failed transaction must disappear.
    const account = await CustomerAccount.findOne({
      customer: customer._id,
    });

    expect(account).toBeNull();

    // No incomplete ledger entry should remain.
    const ledgerCount = await CustomerCreditTransaction.countDocuments({
      customer: customer._id,
    });

    expect(ledgerCount).toBe(0);
  });
});
