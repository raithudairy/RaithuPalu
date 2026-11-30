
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
import Payment from "../models/Payment.js";
import CustomerAccount from "../models/CustomerAccount.js";
import CustomerCreditTransaction from "../models/CustomerCreditTransaction.js";
import MilkEntry from "../models/MilkEntry.js";

import {
  recordPayment,
  reversePayment
} from "../controllers/paymentController.js";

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
    fullName: "Payment Integration Admin",
    mobile: `7${suffix.slice(-9)}`,
    password: "TestAdmin@123",
    role: "ADMIN",
    status: "ACTIVE"
  });

  createdUserIds.push(admin._id);

  const customer = await User.create({
    fullName: "Payment Integration Customer",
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

const invokeRecordPayment = async ({
  adminId,
  customerId,
  amount,
  idempotencyKey,
  paymentMethod = "CASH"
}) => {
  const req = {
    body: {
      customerId: customerId.toString(),
      amountReceived: amount,
      paymentDate: new Date("2026-11-01T00:00:00.000Z"),
      paymentMethod
    },

    user: {
      _id: adminId
    },

    get(headerName) {
      if (headerName.toLowerCase() === "idempotency-key") {
        return idempotencyKey;
      }

      return undefined;
    }
  };

  const res = createResponse();

  await recordPayment(req, res);

  return res;
};

const invokeReversePayment = async ({
  adminId,
  paymentId,
  reason = "Integration test reversal"
}) => {
  const req = {
    params: {
      paymentId: paymentId.toString()
    },

    body: {
      reason
    },

    user: {
      _id: adminId
    }
  };

  const res = createResponse();

  await reversePayment(req, res);

  return res;
};

describe("Payment operations - MongoDB integration", () => {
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
      Payment.createIndexes(),
      CustomerAccount.createIndexes(),
      CustomerCreditTransaction.createIndexes(),
    ]);
  }, 30000);

  afterEach(async () => {
    if (createdCustomerIds.length > 0) {
      await Promise.all([
        Payment.deleteMany({
          customer: { $in: createdCustomerIds }
        }),

        CustomerCreditTransaction.deleteMany({
          customer: { $in: createdCustomerIds }
        }),

        CustomerAccount.deleteMany({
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

  it("allocates payment to outstanding bills in FIFO order", async () => {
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

    const response = await invokeRecordPayment({
      adminId: admin._id,
      customerId: customer._id,
      amount: 150,
      idempotencyKey: `fifo-${Date.now()}`
    });

    expect(response.statusCode).toBe(201);
    expect(response.body.success).toBe(true);

    const savedOldestBill = await Bill.findById(oldestBill._id);
    const savedNewerBill = await Bill.findById(newerBill._id);

    expect(savedOldestBill.totalPaid).toBe(100);
    expect(savedOldestBill.balanceDue).toBe(0);
    expect(savedOldestBill.status).toBe("PAID");

    expect(savedNewerBill.totalPaid).toBe(50);
    expect(savedNewerBill.balanceDue).toBe(150);
    expect(savedNewerBill.status).toBe("PARTIALLY_PAID");

    const payment = await Payment.findOne({
      customer: customer._id
    });

    expect(payment).not.toBeNull();
    expect(payment.amountReceived).toBe(150);
    expect(payment.allocations).toHaveLength(2);

    expect(
      payment.allocations.map((item) => ({
        bill: item.bill.toString(),
        amount: item.amount
      }))
    ).toEqual([
      {
        bill: oldestBill._id.toString(),
        amount: 100
      },
      {
        bill: newerBill._id.toString(),
        amount: 50
      }
    ]);

    expect(payment.unallocatedAmount).toBe(0);
  });

  it("stores excess payment as customer account credit", async () => {
    const { admin, customer } = await createTestUsers();

    const bill = await createBill({
      adminId: admin._id,
      customerId: customer._id,
      month: 3,
      year: 2026,
      amount: 200
    });

    const response = await invokeRecordPayment({
      adminId: admin._id,
      customerId: customer._id,
      amount: 350,
      idempotencyKey: `overpayment-${Date.now()}`
    });

    expect(response.statusCode).toBe(201);

    const savedBill = await Bill.findById(bill._id);

    expect(savedBill.totalPaid).toBe(200);
    expect(savedBill.balanceDue).toBe(0);
    expect(savedBill.status).toBe("PAID");

    const payment = await Payment.findOne({
      customer: customer._id
    });

    expect(payment.amountReceived).toBe(350);
    expect(payment.unallocatedAmount).toBe(150);
    expect(payment.allocations).toHaveLength(1);

    const account = await CustomerAccount.findOne({
      customer: customer._id
    });

    expect(account).not.toBeNull();
    expect(account.availableCredit).toBe(150);

    const creditTransaction = await CustomerCreditTransaction.findOne({
      customer: customer._id,
      source: "PAYMENT_OVERPAYMENT"
    });

    expect(creditTransaction).not.toBeNull();
    expect(creditTransaction.type).toBe("CREDIT");
    expect(creditTransaction.amount).toBe(150);
    expect(creditTransaction.referencePayment.toString()).toBe(
      payment._id.toString()
    );
  });

  it("does not create duplicate payments when the same idempotency key is retried", async () => {
    const { admin, customer } = await createTestUsers();

    const bill = await createBill({
      adminId: admin._id,
      customerId: customer._id,
      month: 4,
      year: 2026,
      amount: 300
    });

    const idempotencyKey = `retry-${Date.now()}`;

    const firstResponse = await invokeRecordPayment({
      adminId: admin._id,
      customerId: customer._id,
      amount: 100,
      idempotencyKey
    });

    expect(firstResponse.statusCode).toBe(201);
    expect(firstResponse.body.replayed).toBe(false);

    const secondResponse = await invokeRecordPayment({
      adminId: admin._id,
      customerId: customer._id,
      amount: 100,
      idempotencyKey
    });

    expect(secondResponse.statusCode).toBe(200);
    expect(secondResponse.body.replayed).toBe(true);

    const paymentCount = await Payment.countDocuments({
      customer: customer._id
    });

    expect(paymentCount).toBe(1);

    const savedBill = await Bill.findById(bill._id);

    // The retry must not apply the payment a second time.
    expect(savedBill.totalPaid).toBe(100);
    expect(savedBill.balanceDue).toBe(200);
  });

  it("reverses an allocated payment and restores the bill balance", async () => {
    const { admin, customer } = await createTestUsers();

    const bill = await createBill({
      adminId: admin._id,
      customerId: customer._id,
      month: 5,
      year: 2026,
      amount: 200
    });

    const paymentResponse = await invokeRecordPayment({
      adminId: admin._id,
      customerId: customer._id,
      amount: 100,
      idempotencyKey: `reverse-${Date.now()}`
    });

    expect(paymentResponse.statusCode).toBe(201);

    const payment = await Payment.findOne({
      customer: customer._id
    });

    const reverseResponse = await invokeReversePayment({
      adminId: admin._id,
      paymentId: payment._id
    });

    expect(reverseResponse.statusCode).toBe(200);
    expect(reverseResponse.body.success).toBe(true);

    const savedBill = await Bill.findById(bill._id);
    const savedPayment = await Payment.findById(payment._id);

    expect(savedBill.totalPaid).toBe(0);
    expect(savedBill.balanceDue).toBe(200);
    expect(savedBill.status).toBe("UNPAID");

    expect(savedPayment.status).toBe("REVERSED");
    expect(savedPayment.reversalReason).toBe(
      "Integration test reversal"
    );
    expect(savedPayment.reversedBy.toString()).toBe(
      admin._id.toString()
    );
    expect(savedPayment.reversedAt).toBeInstanceOf(Date);
  });

  it("blocks reversal of a payment that generated customer credit", async () => {
    const { admin, customer } = await createTestUsers();

    await createBill({
      adminId: admin._id,
      customerId: customer._id,
      month: 6,
      year: 2026,
      amount: 100
    });

    const paymentResponse = await invokeRecordPayment({
      adminId: admin._id,
      customerId: customer._id,
      amount: 150,
      idempotencyKey: `blocked-reverse-${Date.now()}`
    });

    expect(paymentResponse.statusCode).toBe(201);

    const payment = await Payment.findOne({
      customer: customer._id
    });

    expect(payment.unallocatedAmount).toBe(50);

    const reverseResponse = await invokeReversePayment({
      adminId: admin._id,
      paymentId: payment._id
    });

    expect(reverseResponse.statusCode).toBe(409);
    expect(reverseResponse.body.success).toBe(false);

    const unchangedPayment = await Payment.findById(payment._id);

    expect(unchangedPayment.status).toBe("ACTIVE");

    const account = await CustomerAccount.findOne({
      customer: customer._id
    });

    expect(account.availableCredit).toBe(50);
  });
});
