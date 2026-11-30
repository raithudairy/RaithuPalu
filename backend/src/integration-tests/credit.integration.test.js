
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
import Bill from "../models/Bill.js";
import CustomerAccount from "../models/CustomerAccount.js";
import CustomerCreditTransaction from "../models/CustomerCreditTransaction.js";
import MilkEntry from "../models/MilkEntry.js";
import Payment from "../models/Payment.js";

import {
  applyCustomerCredit
} from "../controllers/creditController.js";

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
  const suffix = `${Date.now()}${Math.floor(Math.random() * 10000)}`;

  const admin = await User.create({
    fullName: "Credit Integration Admin",
    mobile: `7${suffix.slice(-9)}`,
    password: "TestAdmin@123",
    role: "ADMIN",
    status: "ACTIVE"
  });

  createdUserIds.push(admin._id);

  const customer = await User.create({
    fullName: "Credit Integration Customer",
    mobile: `8${suffix.slice(-9)}`,
    password: "TestCustomer@123",
    role: "CUSTOMER",
    status: "ACTIVE"
  });

  createdUserIds.push(customer._id);
  createdCustomerIds.push(customer._id);

  return { admin, customer };
};

const createBill = async ({
  adminId,
  customerId,
  month,
  year,
  amount
}) => {
  const periodStart = new Date(Date.UTC(year, month - 1, 1));
  const periodEnd = new Date(Date.UTC(year, month, 1));

  return Bill.create({
    customer: customerId,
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
        amount
      }
    ],
    generatedBy: adminId
  });
};

const invokeApplyCredit = async (adminId, customerId) => {
  const req = {
    params: {
      customerId: customerId.toString()
    },
    user: {
      _id: adminId
    }
  };

  const res = createResponse();

  await applyCustomerCredit(req, res);

  return res;
};

describe("Customer credit application - MongoDB integration", () => {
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
      CustomerAccount.createIndexes(),
      CustomerCreditTransaction.createIndexes(),
      Payment.createIndexes()
    ]);
  }, 30000);

  afterEach(async () => {
    if (createdCustomerIds.length > 0) {
      await Promise.all([
        CustomerCreditTransaction.deleteMany({
          customer: { $in: createdCustomerIds }
        }),

        CustomerAccount.deleteMany({
          customer: { $in: createdCustomerIds }
        }),

        Payment.deleteMany({
          customer: { $in: createdCustomerIds }
        }),

        Bill.deleteMany({
          customer: { $in: createdCustomerIds }
        }),

        MilkEntry.deleteMany({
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

  it("applies customer credit to outstanding bills in FIFO order", async () => {
    const { admin, customer } = await createTestUsers();

    const oldestBill = await createBill({
      adminId: admin._id,
      customerId: customer._id,
      month: 1,
      year: 2026,
      amount: 100
    });

    const newerBill = await createBill({
      adminId: admin._id,
      customerId: customer._id,
      month: 2,
      year: 2026,
      amount: 200
    });

    await CustomerAccount.create({
      customer: customer._id,
      availableCredit: 150,
      currency: "INR"
    });

    const response = await invokeApplyCredit(
      admin._id,
      customer._id
    );

    expect(response.statusCode).toBe(200);
    expect(response.body.success).toBe(true);
    expect(response.body.data.totalApplied).toBe(150);
    expect(response.body.data.remainingCredit).toBe(0);

    const savedOldestBill = await Bill.findById(oldestBill._id);
    const savedNewerBill = await Bill.findById(newerBill._id);

    expect(savedOldestBill.creditApplied).toBe(100);
    expect(savedOldestBill.balanceDue).toBe(0);
    expect(savedOldestBill.status).toBe("PAID");

    expect(savedNewerBill.creditApplied).toBe(50);
    expect(savedNewerBill.balanceDue).toBe(150);
    expect(savedNewerBill.status).toBe("PARTIALLY_PAID");

    const account = await CustomerAccount.findOne({
      customer: customer._id
    });

    expect(account.availableCredit).toBe(0);

    const transactions = await CustomerCreditTransaction.find({
      customer: customer._id
    }).sort({ createdAt: 1 });

    expect(transactions).toHaveLength(2);

    expect(
      transactions.map((transaction) => ({
        type: transaction.type,
        source: transaction.source,
        amount: transaction.amount,
        referenceBill: transaction.referenceBill.toString()
      }))
    ).toEqual([
      {
        type: "DEBIT",
        source: "BILL_APPLICATION",
        amount: 100,
        referenceBill: oldestBill._id.toString()
      },
      {
        type: "DEBIT",
        source: "BILL_APPLICATION",
        amount: 50,
        referenceBill: newerBill._id.toString()
      }
    ]);
  });

  it("does not consume credit when there are no outstanding bills", async () => {
    const { admin, customer } = await createTestUsers();

    await CustomerAccount.create({
      customer: customer._id,
      availableCredit: 250,
      currency: "INR"
    });

    const response = await invokeApplyCredit(
      admin._id,
      customer._id
    );

    expect(response.statusCode).toBe(400);
    expect(response.body.success).toBe(false);

    const account = await CustomerAccount.findOne({
      customer: customer._id
    });

    expect(account.availableCredit).toBe(250);

    const transactionCount =
      await CustomerCreditTransaction.countDocuments({
        customer: customer._id
      });

    expect(transactionCount).toBe(0);
  });

  it("rejects credit application when the customer has no available credit", async () => {
    const { admin, customer } = await createTestUsers();

    await createBill({
      adminId: admin._id,
      customerId: customer._id,
      month: 3,
      year: 2026,
      amount: 100
    });

    const response = await invokeApplyCredit(
      admin._id,
      customer._id
    );

    expect(response.statusCode).toBe(400);
    expect(response.body.success).toBe(false);

    const savedBill = await Bill.findOne({
      customer: customer._id
    });

    expect(savedBill.creditApplied).toBe(0);
    expect(savedBill.balanceDue).toBe(100);
  });
});
