
import mongoose from "mongoose";
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it
} from "vitest";

import User from "../models/User.js";
import MilkEntry from "../models/MilkEntry.js";
import Bill from "../models/Bill.js";
import BillAdjustment from "../models/BillAdjustment.js";
import CustomerAccount from "../models/CustomerAccount.js";
import CustomerCreditTransaction from "../models/CustomerCreditTransaction.js";

import { generateMonthlyBill } from "../controllers/billController.js";

const REQUIRED_DATABASE = "raithu_palu_test";

let createdUserIds = [];
let createdCustomerIds = [];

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
  }
});

const createTestUsers = async () => {
  const uniqueSuffix = `${Date.now()}${Math.floor(Math.random() * 10000)}`;

  const admin = await User.create({
    fullName: "Integration Test Admin",
    mobile: `7${uniqueSuffix.slice(-9)}`,
    password: "TestAdmin@123",
    role: "ADMIN",
    status: "ACTIVE"
  });

  createdUserIds.push(admin._id);

  const customer = await User.create({
    fullName: "Integration Test Customer",
    mobile: `8${uniqueSuffix.slice(-9)}`,
    password: "TestCustomer@123",
    role: "CUSTOMER",
    status: "ACTIVE"
  });

  createdUserIds.push(customer._id);
  createdCustomerIds.push(customer._id);

  return { admin, customer };
};

const invokeBillGeneration = async (
  adminId,
  customerId,
  billingMonth,
  billingYear
) => {
  const req = {
    body: {
      customerId: customerId.toString(),
      billingMonth,
      billingYear
    },
    user: {
      _id: adminId
    }
  };

  const res = createResponse();

  await generateMonthlyBill(req, res);

  return res;
};

describe("Monthly bill generation - MongoDB integration", () => {
  beforeAll(async () => {
    const uri = process.env.MONGODB_TEST_URI;

    if (!uri) {
      throw new Error("MONGODB_TEST_URI is missing.");
    }

    const parsedUri = new URL(uri);

    const databaseName = decodeURIComponent(
      parsedUri.pathname.replace(/^\/+/, "")
    );

    if (databaseName !== REQUIRED_DATABASE) {
      throw new Error(
        `Unsafe database "${databaseName}". Expected "${REQUIRED_DATABASE}".`
      );
    }

    await mongoose.connect(uri, {
      serverSelectionTimeoutMS: 10000
    });

    const hello = await mongoose.connection.db.admin().command({
      hello: 1
    });

    if (!hello.setName && hello.msg !== "isdbgrid") {
      throw new Error(
        "MongoDB transactions require a replica set or supported sharded cluster."
      );
    }

    await Promise.all([
  User.createIndexes(),
  Bill.createIndexes(),
  BillAdjustment.createIndexes(),
  CustomerAccount.createIndexes(),
  CustomerCreditTransaction.createIndexes()
]);
  }, 30000);

  afterEach(async () => {
    if (createdCustomerIds.length > 0) {
      await Promise.all([
        MilkEntry.deleteMany({
          customer: { $in: createdCustomerIds }
        }),

        Bill.deleteMany({
          customer: { $in: createdCustomerIds }
        }),

        BillAdjustment.deleteMany({
          customer: { $in: createdCustomerIds }
        }),

        CustomerAccount.deleteMany({
          customer: { $in: createdCustomerIds }
        }),

        CustomerCreditTransaction.deleteMany({
          customer: { $in: createdCustomerIds }
        })
      ]);
    }

    if (createdUserIds.length > 0) {
      await User.deleteMany({
        _id: { $in: createdUserIds }
      });
    }

    createdUserIds = [];
    createdCustomerIds = [];
  }, 30000);

  afterAll(async () => {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }
  });

  it("generates a bill for the current month and regenerates it after a milk-entry correction", async () => {
    const { admin, customer } = await createTestUsers();

    // Use the current month so this test also verifies open-month generation.
    const now = new Date();
    const billingMonth = now.getMonth() + 1;
    const billingYear = now.getFullYear();

    const periodStart = new Date(
      Date.UTC(billingYear, billingMonth - 1, 1)
    );

    const deliveryDate = new Date(periodStart);

    // Create two real milk-entry documents.
    await MilkEntry.create([
      {
        customer: customer._id,
        deliveryDate,
        session: "MORNING",
        quantity: 1,
        pricePerLitre: 80,
        createdBy: admin._id
      },
      {
        customer: customer._id,
        deliveryDate,
        session: "EVENING",
        quantity: 0.5,
        pricePerLitre: 90,
        createdBy: admin._id
      }
    ]);

    const savedEntries = await MilkEntry.find({
      customer: customer._id
    }).sort({ session: 1 });

    expect(savedEntries).toHaveLength(2);

    const entryAmounts = savedEntries.map((entry) => entry.amount);

    expect(entryAmounts).toEqual([45, 80]);

    // First generation must work even though the month is still open.
    const firstResponse = await invokeBillGeneration(
      admin._id,
      customer._id,
      billingMonth,
      billingYear
    );

    expect(firstResponse.statusCode).toBe(201);
    expect(firstResponse.body.success).toBe(true);

    let bill = await Bill.findOne({
      customer: customer._id,
      billingMonth,
      billingYear
    });

    expect(bill).not.toBeNull();

    // 1 × ₹80 + 0.5 × ₹90 = ₹125.
    expect(bill.milkCharges).toBe(125);
    expect(bill.periodAmountDue).toBe(125);
    expect(bill.totalPaid).toBe(0);
    expect(bill.creditApplied).toBe(0);
    expect(bill.balanceDue).toBe(125);
    expect(bill.status).toBe("UNPAID");
    expect(bill.milkEntries).toHaveLength(2);

    const originalBillId = bill._id.toString();

    const initialBillCount = await Bill.countDocuments({
      customer: customer._id,
      billingMonth,
      billingYear
    });

    expect(initialBillCount).toBe(1);

    // Simulate existing payment and credit allocations.
    // These values must survive regeneration unchanged.
    bill.totalPaid = 20;
    bill.creditApplied = 10;
    await bill.save();

    // Correct the morning milk quantity from 1L to 1.5L.
    const morningEntry = savedEntries.find(
      (entry) => entry.session === "MORNING"
    );

    expect(morningEntry).toBeDefined();

    morningEntry.quantity = 1.5;
    await morningEntry.save();

    // Regenerate the same billing period.
    const regenerationResponse = await invokeBillGeneration(
      admin._id,
      customer._id,
      billingMonth,
      billingYear
    );

    expect(regenerationResponse.statusCode).toBe(201);
    expect(regenerationResponse.body.success).toBe(true);

    const regeneratedBill = await Bill.findOne({
      customer: customer._id,
      billingMonth,
      billingYear
    });

    expect(regeneratedBill).not.toBeNull();

    // The same bill document must be updated, not replaced.
    expect(regeneratedBill._id.toString()).toBe(originalBillId);

    // Updated charges: 1.5 × ₹80 + 0.5 × ₹90 = ₹165.
    expect(regeneratedBill.milkCharges).toBe(165);
    expect(regeneratedBill.periodAmountDue).toBe(165);

    // Existing payment and credit allocations must remain intact.
    expect(regeneratedBill.totalPaid).toBe(20);
    expect(regeneratedBill.creditApplied).toBe(10);

    // ₹165 - ₹20 - ₹10 = ₹135.
    expect(regeneratedBill.balanceDue).toBe(135);
    expect(regeneratedBill.status).toBe("PARTIALLY_PAID");

    // The regenerated snapshot must contain the corrected quantity.
    expect(regeneratedBill.milkEntries).toHaveLength(2);

    const regeneratedMorningEntry = regeneratedBill.milkEntries.find(
      (entry) => entry.session === "MORNING"
    );

    expect(regeneratedMorningEntry.quantity).toBe(1.5);
    expect(regeneratedMorningEntry.amount).toBe(120);

    // Regeneration must not create a second bill.
    const finalBillCount = await Bill.countDocuments({
      customer: customer._id,
      billingMonth,
      billingYear
    });

    expect(finalBillCount).toBe(1);
  });
});
