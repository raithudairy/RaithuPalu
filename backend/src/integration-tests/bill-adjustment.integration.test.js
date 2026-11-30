
import mongoose from "mongoose";
import { beforeAll, afterAll, beforeEach, afterEach, describe, expect, it } from "vitest";

import User from "../models/User.js";
import Bill from "../models/Bill.js";
import BillAdjustment from "../models/BillAdjustment.js";
import CustomerAccount from "../models/CustomerAccount.js";
import CustomerCreditTransaction from "../models/CustomerCreditTransaction.js";

import {
  createBillAdjustment,
  getBillAdjustments,
  applyBillAdjustment,
  cancelBillAdjustment,
} from "../controllers/billAdjustmentController.js";

import { generateMonthlyBill } from "../controllers/billController.js";

const TEST_DATABASE_NAME = "raithu_palu_test";

let admin;
let customer;
let createdCustomerIds = [];
let mobileCounter = 0;

const createResponse = () => {
  const response = {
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
  };

  return response;
};

const invokeController = async (controller, request) => {
  const response = createResponse();
  await controller(request, response);
  return response;
};

const createTestUsers = async () => {
  mobileCounter += 1;

  const mobile = String(
    6000000000 + (Date.now() % 1000000000) + mobileCounter
  );

  admin = await User.create({
    fullName: "Integration Test Admin",
    mobile,
    password: "TestPassword123!",
    role: "ADMIN",
    status: "ACTIVE",
  });

  customer = await User.create({
    fullName: "Integration Test Customer",
    mobile: String(Number(mobile) + 1),
    password: "TestPassword123!",
    role: "CUSTOMER",
    status: "ACTIVE",
  });

  createdCustomerIds.push(customer._id);
};

const createBill = async ({
  month,
  year,
  amount,
  totalPaid = 0,
}) => {
  const periodStart = new Date(Date.UTC(year, month - 1, 1));
  const periodEnd = new Date(Date.UTC(year, month, 1));

  const bill = await Bill.create({
    customer: customer._id,
    billingMonth: month,
    billingYear: year,
    periodStart,
    periodEnd,

    milkEntries:
      amount > 0
        ? [
            {
              milkEntry: new mongoose.Types.ObjectId(),
              deliveryDate: new Date(
                Date.UTC(year, month - 1, 10)
              ),
              session: "MORNING",
              quantity: 1,
              pricePerLitre: amount,
              amount,
            },
          ]
        : [],

    totalPaid,
    creditApplied: 0,
    generatedBy: admin._id,
  });

  return bill;
};

const createAdjustment = async ({
  originalBill,
  type = "CREDIT",
  amount = 50,
  reason = "Integration test adjustment",
}) => {
  const response = await invokeController(createBillAdjustment, {
    body: {
      originalBillId: originalBill._id.toString(),
      type,
      amount,
      reason,
    },
    user: { _id: admin._id },
  });

  expect(response.statusCode).toBe(201);
  expect(response.body.success).toBe(true);

  return response.body.data.adjustment;
};

beforeAll(async () => {
  const uri = process.env.MONGODB_TEST_URI;

  if (!uri) {
    throw new Error("MONGODB_TEST_URI is missing.");
  }

  const parsedUri = new URL(uri);
  const databaseName = parsedUri.pathname.replace("/", "");

  if (databaseName !== TEST_DATABASE_NAME) {
    throw new Error(
      `Unsafe integration-test database: ${databaseName}. ` +
        `Expected: ${TEST_DATABASE_NAME}`
    );
  }

  await mongoose.connect(uri);

  const hello = await mongoose.connection.db.admin().command({
    hello: 1,
  });

  if (!hello.setName && !hello.msg?.includes("isdbgrid")) {
    throw new Error(
      "MongoDB transactions require a replica set or sharded cluster."
    );
  }

  await Promise.all([
    User.init(),
    Bill.init(),
    BillAdjustment.init(),
    CustomerAccount.init(),
    CustomerCreditTransaction.init(),
  ]);
}, 30000);

beforeEach(async () => {
  await createTestUsers();
});

afterEach(async () => {
  if (createdCustomerIds.length === 0) return;

  await Promise.all([
    BillAdjustment.deleteMany({
      customer: { $in: createdCustomerIds },
    }),
    CustomerCreditTransaction.deleteMany({
      customer: { $in: createdCustomerIds },
    }),
    CustomerAccount.deleteMany({
      customer: { $in: createdCustomerIds },
    }),
    Bill.deleteMany({
      customer: { $in: createdCustomerIds },
    }),
    User.deleteMany({
      _id: {
        $in: [
          ...createdCustomerIds,
          ...(admin?._id ? [admin._id] : []),
        ],
      },
    }),
  ]);

  createdCustomerIds = [];
  admin = null;
  customer = null;
});

afterAll(async () => {
  await mongoose.disconnect();
}, 30000);

describe("Bill adjustment integration tests", () => {
  it("creates a pending credit adjustment against a fully paid bill", async () => {
    const originalBill = await createBill({
      month: 1,
      year: 2025,
      amount: 100,
      totalPaid: 100,
    });

    const adjustment = await createAdjustment({
      originalBill,
      type: "CREDIT",
      amount: 50,
      reason: "Customer overcharged",
    });

    expect(adjustment.status).toBe("PENDING");
    expect(adjustment.type).toBe("CREDIT");
    expect(adjustment.amount).toBe(50);
    expect(adjustment.customer.toString()).toBe(
      customer._id.toString()
    );
    expect(adjustment.originalBill.toString()).toBe(
      originalBill._id.toString()
    );

    const saved = await BillAdjustment.findById(adjustment._id);

    expect(saved).not.toBeNull();
    expect(saved.status).toBe("PENDING");
  });

  it("rejects adjustment creation against an unpaid bill", async () => {
    const originalBill = await createBill({
      month: 2,
      year: 2025,
      amount: 100,
    });

    const response = await invokeController(createBillAdjustment, {
      body: {
        originalBillId: originalBill._id.toString(),
        type: "CREDIT",
        amount: 50,
        reason: "Customer overcharged",
      },
      user: { _id: admin._id },
    });

    expect(response.statusCode).toBe(400);
    expect(response.body.success).toBe(false);

    const count = await BillAdjustment.countDocuments({
      customer: customer._id,
    });

    expect(count).toBe(0);
  });

  it("rejects invalid adjustment data", async () => {
    const originalBill = await createBill({
      month: 3,
      year: 2025,
      amount: 100,
      totalPaid: 100,
    });

    const invalidAmountResponse = await invokeController(
      createBillAdjustment,
      {
        body: {
          originalBillId: originalBill._id.toString(),
          type: "CREDIT",
          amount: 10.123,
          reason: "Invalid decimal amount",
        },
        user: { _id: admin._id },
      }
    );

    expect(invalidAmountResponse.statusCode).toBe(400);

    const invalidTypeResponse = await invokeController(
      createBillAdjustment,
      {
        body: {
          originalBillId: originalBill._id.toString(),
          type: "INVALID",
          amount: 50,
          reason: "Invalid adjustment type",
        },
        user: { _id: admin._id },
      }
    );

    expect(invalidTypeResponse.statusCode).toBe(400);

    const invalidReasonResponse = await invokeController(
      createBillAdjustment,
      {
        body: {
          originalBillId: originalBill._id.toString(),
          type: "CREDIT",
          amount: 50,
          reason: "No",
        },
        user: { _id: admin._id },
      }
    );

    expect(invalidReasonResponse.statusCode).toBe(400);

    expect(
      await BillAdjustment.countDocuments({
        customer: customer._id,
      })
    ).toBe(0);
  });

  it("lists adjustments with customer and status filters", async () => {
    const originalBill = await createBill({
      month: 4,
      year: 2025,
      amount: 100,
      totalPaid: 100,
    });

    await createAdjustment({
      originalBill,
      amount: 25,
    });

    const response = await invokeController(getBillAdjustments, {
      query: {
        customerId: customer._id.toString(),
        status: "PENDING",
        page: "1",
        limit: "10",
      },
    });

    expect(response.statusCode).toBe(200);
    expect(response.body.success).toBe(true);
    expect(response.body.data.adjustments).toHaveLength(1);
    expect(response.body.data.pagination.total).toBe(1);
    expect(response.body.data.adjustments[0].status).toBe("PENDING");
  });

  it("applies a credit adjustment to a later bill and stores excess as account credit", async () => {
    const originalBill = await createBill({
      month: 5,
      year: 2025,
      amount: 100,
      totalPaid: 100,
    });

    const targetBill = await createBill({
      month: 6,
      year: 2025,
      amount: 100,
    });

    const adjustment = await createAdjustment({
      originalBill,
      type: "CREDIT",
      amount: 150,
      reason: "Credit for incorrect previous billing",
    });

    const response = await invokeController(applyBillAdjustment, {
      params: {
        adjustmentId: adjustment._id.toString(),
      },
      body: {
        targetBillId: targetBill._id.toString(),
      },
      user: { _id: admin._id },
    });

    expect(response.statusCode).toBe(200);
    expect(response.body.success).toBe(true);
    expect(response.body.data.amountAppliedToBill).toBe(100);
    expect(response.body.data.creditRemainder).toBe(50);

    const updatedBill = await Bill.findById(targetBill._id);
    expect(updatedBill.balanceDue).toBe(0);
    expect(updatedBill.status).toBe("PAID");
    expect(updatedBill.adjustmentTotal).toBe(-100);

    const updatedAdjustment = await BillAdjustment.findById(
      adjustment._id
    );

    expect(updatedAdjustment.status).toBe("APPLIED");
    expect(updatedAdjustment.appliedAmount).toBe(100);
    expect(updatedAdjustment.creditRemainder).toBe(50);
    expect(updatedAdjustment.appliedToBill.toString()).toBe(
      targetBill._id.toString()
    );

    const account = await CustomerAccount.findOne({
      customer: customer._id,
    });

    expect(account.availableCredit).toBe(50);

    const ledger = await CustomerCreditTransaction.find({
      customer: customer._id,
    });

    expect(ledger).toHaveLength(1);
    expect(ledger[0].type).toBe("CREDIT");
    expect(ledger[0].source).toBe("BILL_ADJUSTMENT");
    expect(ledger[0].amount).toBe(50);
  });

  it("applies a debit adjustment and increases the target bill balance", async () => {
    const originalBill = await createBill({
      month: 7,
      year: 2025,
      amount: 100,
      totalPaid: 100,
    });

    const targetBill = await createBill({
      month: 8,
      year: 2025,
      amount: 100,
    });

    const adjustment = await createAdjustment({
      originalBill,
      type: "DEBIT",
      amount: 25,
      reason: "Previously omitted charge",
    });

    const response = await invokeController(applyBillAdjustment, {
      params: {
        adjustmentId: adjustment._id.toString(),
      },
      body: {
        targetBillId: targetBill._id.toString(),
      },
      user: { _id: admin._id },
    });

    expect(response.statusCode).toBe(200);

    const updatedBill = await Bill.findById(targetBill._id);

    expect(updatedBill.adjustmentTotal).toBe(25);
    expect(updatedBill.balanceDue).toBe(125);
    expect(updatedBill.status).toBe("UNPAID");

    const updatedAdjustment = await BillAdjustment.findById(
      adjustment._id
    );

    expect(updatedAdjustment.status).toBe("APPLIED");
    expect(updatedAdjustment.appliedAmount).toBe(25);
    expect(updatedAdjustment.creditRemainder).toBe(0);
  });

  it("cancels a pending adjustment and preserves the cancellation reason", async () => {
    const originalBill = await createBill({
      month: 9,
      year: 2025,
      amount: 100,
      totalPaid: 100,
    });

    const adjustment = await createAdjustment({
      originalBill,
      amount: 50,
    });

    const response = await invokeController(cancelBillAdjustment, {
      params: {
        adjustmentId: adjustment._id.toString(),
      },
      body: {
        cancellationReason: "Adjustment entered incorrectly",
      },
    });

    expect(response.statusCode).toBe(200);
    expect(response.body.success).toBe(true);

    const saved = await BillAdjustment.findById(adjustment._id);

    expect(saved.status).toBe("CANCELLED");
    expect(saved.cancellationReason).toBe(
      "Adjustment entered incorrectly"
    );
    expect(saved.cancelledAt).toBeInstanceOf(Date);
  });

  it("does not allow an applied adjustment to be cancelled", async () => {
    const originalBill = await createBill({
      month: 10,
      year: 2025,
      amount: 100,
      totalPaid: 100,
    });

    const targetBill = await createBill({
      month: 11,
      year: 2025,
      amount: 100,
    });

    const adjustment = await createAdjustment({
      originalBill,
      amount: 25,
    });

    const applyResponse = await invokeController(applyBillAdjustment, {
      params: {
        adjustmentId: adjustment._id.toString(),
      },
      body: {
        targetBillId: targetBill._id.toString(),
      },
      user: { _id: admin._id },
    });

    expect(applyResponse.statusCode).toBe(200);

    const cancelResponse = await invokeController(
      cancelBillAdjustment,
      {
        params: {
          adjustmentId: adjustment._id.toString(),
        },
        body: {
          cancellationReason: "Attempt to cancel applied adjustment",
        },
      }
    );

    expect(cancelResponse.statusCode).toBe(400);

    const saved = await BillAdjustment.findById(adjustment._id);
    expect(saved.status).toBe("APPLIED");
  });

  it("automatically processes pending adjustments during monthly bill generation", async () => {
    const originalBill = await createBill({
      month: 12,
      year: 2025,
      amount: 100,
      totalPaid: 100,
    });

    const adjustment = await createAdjustment({
      originalBill,
      type: "DEBIT",
      amount: 40,
      reason: "Additional charge for monthly bill",
    });

    const response = await invokeController(generateMonthlyBill, {
      body: {
        customerId: customer._id.toString(),
        billingMonth: 10,
        billingYear: 2026,
      },
      user: { _id: admin._id },
    });

    expect(response.statusCode).toBe(201);
    expect(response.body.success).toBe(true);

    const generatedBill = await Bill.findOne({
      customer: customer._id,
      billingMonth: 10,
      billingYear: 2026,
    });

    expect(generatedBill).not.toBeNull();
    expect(generatedBill.milkCharges).toBe(0);
    expect(generatedBill.adjustmentTotal).toBe(40);
    expect(generatedBill.periodAmountDue).toBe(40);
    expect(generatedBill.balanceDue).toBe(40);
    expect(generatedBill.status).toBe("UNPAID");
    expect(generatedBill.adjustments).toHaveLength(1);
    expect(generatedBill.adjustments[0].type).toBe("DEBIT");
    expect(generatedBill.adjustments[0].amount).toBe(40);

    const updatedAdjustment = await BillAdjustment.findById(
      adjustment._id
    );

    expect(updatedAdjustment.status).toBe("APPLIED");
    expect(updatedAdjustment.appliedAmount).toBe(40);
    expect(updatedAdjustment.creditRemainder).toBe(0);
  });
});
