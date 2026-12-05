
import {
  describe,
  it,
  expect,
  beforeEach,
  afterEach,
  vi,
} from "vitest";
import request from "supertest";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";

vi.mock("../models/User.js", () => ({
  default: {
    findById: vi.fn(),
    findOne: vi.fn(),
  },
}));

vi.mock("../models/MilkEntry.js", () => ({
  default: {
    find: vi.fn(),
  },
}));

vi.mock("../models/Bill.js", () => ({
  default: {
    findOne: vi.fn(),
    find: vi.fn(),
    create: vi.fn(),
  },
}));

vi.mock("../models/Payment.js", () => ({
  default: {
    findOne: vi.fn(),
    find: vi.fn(),
    create: vi.fn(),
    findById: vi.fn(),
  },
}));

vi.mock("../models/BillAdjustment.js", () => ({
  default: {
    find: vi.fn(),
  },
}));

vi.mock("../models/CustomerAccount.js", () => ({
  default: {
    findOne: vi.fn(),
    create: vi.fn(),
  },
}));

vi.mock("../models/CustomerCreditTransaction.js", () => ({
  default: {
    create: vi.fn(),
  },
}));

vi.mock("../services/notificationService.js", () => ({
  notifyCustomer: vi.fn().mockResolvedValue(null),
  notifyAdmins: vi.fn().mockResolvedValue([]),
}));

import User from "../models/User.js";
import MilkEntry from "../models/MilkEntry.js";
import Bill from "../models/Bill.js";
import Payment from "../models/Payment.js";
import BillAdjustment from "../models/BillAdjustment.js";
import CustomerAccount from "../models/CustomerAccount.js";
import CustomerCreditTransaction from "../models/CustomerCreditTransaction.js";
import { notifyCustomer } from "../services/notificationService.js";
import app from "../app.js";

process.env.JWT_SECRET = "raithu-palu-test-secret-only";

const ADMIN_ID = "507f1f77bcf86cd799439011";
const CUSTOMER_ID = "507f1f77bcf86cd799439012";
const BILL_ID = "507f1f77bcf86cd799439013";
const PAYMENT_ID = "507f1f77bcf86cd799439014";

const adminUser = {
  _id: ADMIN_ID,
  fullName: "Test Admin",
  mobile: "9876543210",
  role: "ADMIN",
  status: "ACTIVE",
  tokenVersion: 0,
};

const customerUser = {
  _id: CUSTOMER_ID,
  fullName: "Test Customer",
  mobile: "9876543211",
  role: "CUSTOMER",
  status: "ACTIVE",
  tokenVersion: 0,
};

const adminToken = jwt.sign(
  { userId: ADMIN_ID, tokenVersion: 0 },
  process.env.JWT_SECRET,
  { expiresIn: "1h" }
);

const customerToken = jwt.sign(
  { userId: CUSTOMER_ID, tokenVersion: 0 },
  process.env.JWT_SECRET,
  { expiresIn: "1h" }
);

const queryResult = (value) => ({
  session: vi.fn().mockResolvedValue(value),
});

const sortedQueryResult = (value) => {
  const query = {
    sort: vi.fn(),
  };

  query.sort.mockReturnValue(queryResult(value));

  return query;
};

const createSession = () => ({
  withTransaction: vi.fn(async (callback) => callback()),
  endSession: vi.fn().mockResolvedValue(undefined),
});

let activeSession;

const mockBill = (overrides = {}) => ({
  _id: BILL_ID,
  customer: CUSTOMER_ID,
  periodStart: new Date("2026-09-01T00:00:00.000Z"),
  periodEnd: new Date("2026-10-01T00:00:00.000Z"),
  milkCharges: 100,
  adjustmentTotal: 0,
  periodAmountDue: 100,
  statementTotalDue: 100,
  openingBalanceSnapshot: 0,
  totalPaid: 0,
  creditApplied: 0,
  balanceDue: 100,
  status: "UNPAID",
  save: vi.fn().mockResolvedValue(true),
  ...overrides,
});

const mockPayment = (overrides = {}) => ({
  _id: PAYMENT_ID,
  customer: CUSTOMER_ID,
  amountReceived: 100,
  paymentMethod: "CASH",
  unallocatedAmount: 0,
  allocations: [],
  status: "ACTIVE",
  save: vi.fn().mockResolvedValue(true),
  ...overrides,
});

describe("Raithu Palu - Billing and Payment Tests", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    activeSession = createSession();

    vi.spyOn(mongoose, "startSession").mockResolvedValue(activeSession);

    User.findById.mockReturnValue({
      select: vi.fn().mockResolvedValue(adminUser),
    });
    notifyCustomer.mockResolvedValue(null);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  // --------------------------------------------------
  // BILL GENERATION
  // --------------------------------------------------

  describe("Monthly Bill Generation", () => {
    it("should reject bill generation with an invalid customer ID", async () => {
      const response = await request(app)
        .post("/api/v1/admin/bills/generate")
        .set("Authorization", `Bearer ${adminToken}`)
        .send({
          customerId: "invalid-id",
          billingMonth: 10,
          billingYear: 2026,
        });

      expect(response.status).toBe(400);
      expect(response.body.success).toBe(false);
      expect(mongoose.startSession).not.toHaveBeenCalled();
    });

    it("should reject an invalid billing month", async () => {
      const response = await request(app)
        .post("/api/v1/admin/bills/generate")
        .set("Authorization", `Bearer ${adminToken}`)
        .send({
          customerId: CUSTOMER_ID,
          billingMonth: 13,
          billingYear: 2026,
        });

      expect(response.status).toBe(400);
      expect(response.body.success).toBe(false);
      expect(mongoose.startSession).not.toHaveBeenCalled();
    });

    it("should reject an invalid billing year", async () => {
      const response = await request(app)
        .post("/api/v1/admin/bills/generate")
        .set("Authorization", `Bearer ${adminToken}`)
        .send({
          customerId: CUSTOMER_ID,
          billingMonth: 10,
          billingYear: 1800,
        });

      expect(response.status).toBe(400);
      expect(response.body.success).toBe(false);
      expect(mongoose.startSession).not.toHaveBeenCalled();
    });

    it("should allow bill generation for the current month", async () => {
      const now = new Date();
      const currentMonth = now.getMonth() + 1;
      const currentYear = now.getFullYear();

      const generatedBill = mockBill({
        billingMonth: currentMonth,
        billingYear: currentYear,
        milkCharges: 0,
        periodAmountDue: 0,
        statementTotalDue: 0,
        balanceDue: 0,
        status: "PAID",
      });

      User.findOne.mockReturnValue(queryResult(customerUser));
      Bill.findOne.mockReturnValue(queryResult(null));
      MilkEntry.find.mockReturnValue(sortedQueryResult([]));
      BillAdjustment.find.mockReturnValue(sortedQueryResult([]));
      CustomerAccount.findOne.mockReturnValue(queryResult(null));

      Bill.find
        .mockReturnValueOnce(sortedQueryResult([]))
        .mockReturnValueOnce(queryResult([]));

      Bill.create.mockResolvedValue([generatedBill]);

      const response = await request(app)
        .post("/api/v1/admin/bills/generate")
        .set("Authorization", `Bearer ${adminToken}`)
        .send({
          customerId: CUSTOMER_ID,
          billingMonth: currentMonth,
          billingYear: currentYear,
        });

      expect(response.status).toBe(201);
      expect(response.body.success).toBe(true);
      expect(Bill.create).toHaveBeenCalledTimes(1);
      expect(activeSession.endSession).toHaveBeenCalled();
    });

    it("should reject generation when the customer does not exist", async () => {
      User.findOne.mockReturnValue(queryResult(null));

      const response = await request(app)
        .post("/api/v1/admin/bills/generate")
        .set("Authorization", `Bearer ${adminToken}`)
        .send({
          customerId: CUSTOMER_ID,
          billingMonth: 10,
          billingYear: 2026,
        });

      expect(response.status).toBe(404);
      expect(response.body.success).toBe(false);
      expect(Bill.create).not.toHaveBeenCalled();
    });

    it("should regenerate an existing monthly bill without replacing its identity or allocations", async () => {
      const existingBill = mockBill({
        billingMonth: 10,
        billingYear: 2026,
        milkCharges: 100,
        periodAmountDue: 100,
        statementTotalDue: 100,
        openingBalanceSnapshot: 25,
        totalPaid: 30,
        creditApplied: 10,
        balanceDue: 60,
        milkEntries: [],
        adjustments: [],
      });

      const updatedMilkEntries = [
        {
          _id: "507f1f77bcf86cd799439021",
          deliveryDate: new Date("2026-10-01T00:00:00.000Z"),
          session: "MORNING",
          quantity: 1.5,
          pricePerLitre: 80,
          amount: 120,
        },
      ];

      User.findOne.mockReturnValue(queryResult(customerUser));
      Bill.findOne.mockReturnValue(queryResult(existingBill));
      MilkEntry.find.mockReturnValue(sortedQueryResult(updatedMilkEntries));
      BillAdjustment.find.mockReturnValue(sortedQueryResult([]));
      CustomerAccount.findOne.mockReturnValue(queryResult(null));

      const originalBillId = existingBill._id;
      const originalOpeningBalance = existingBill.openingBalanceSnapshot;

      const response = await request(app)
        .post("/api/v1/admin/bills/generate")
        .set("Authorization", `Bearer ${adminToken}`)
        .send({
          customerId: CUSTOMER_ID,
          billingMonth: 10,
          billingYear: 2026,
        });

      expect(response.status).toBe(201);
      expect(response.body.success).toBe(true);
      expect(existingBill.save).toHaveBeenCalled();
      expect(Bill.create).not.toHaveBeenCalled();

      expect(existingBill._id).toBe(originalBillId);
      expect(existingBill.totalPaid).toBe(30);
      expect(existingBill.creditApplied).toBe(10);
      expect(existingBill.openingBalanceSnapshot).toBe(originalOpeningBalance);
      expect(existingBill.milkEntries).toHaveLength(1);
      expect(existingBill.milkEntries[0]).toEqual(
        expect.objectContaining({
          quantity: 1.5,
          pricePerLitre: 80,
          amount: 120,
        })
      );
      expect(activeSession.endSession).toHaveBeenCalled();
    });

    it("should generate a monthly bill using milk-entry snapshots", async () => {
      const milkEntries = [
        {
          _id: "507f1f77bcf86cd799439021",
          deliveryDate: new Date("2026-10-01T00:00:00.000Z"),
          session: "MORNING",
          quantity: 1,
          pricePerLitre: 80,
          amount: 80,
        },
        {
          _id: "507f1f77bcf86cd799439022",
          deliveryDate: new Date("2026-10-02T00:00:00.000Z"),
          session: "EVENING",
          quantity: 0.5,
          pricePerLitre: 80,
          amount: 40,
        },
      ];

      const generatedBill = mockBill({
        billingMonth: 10,
        billingYear: 2026,
        milkCharges: 120,
        periodAmountDue: 120,
        statementTotalDue: 120,
        balanceDue: 120,
      });

      User.findOne.mockReturnValue(queryResult(customerUser));
      Bill.findOne.mockReturnValue(queryResult(null));

      MilkEntry.find.mockReturnValue(
        sortedQueryResult(milkEntries)
      );

      BillAdjustment.find.mockReturnValue(
        sortedQueryResult([])
      );

      CustomerAccount.findOne.mockReturnValue(
        queryResult(null)
      );

      Bill.find
        .mockReturnValueOnce(sortedQueryResult([]))
        .mockReturnValueOnce(queryResult([]));

      Bill.create.mockResolvedValue([generatedBill]);

      const response = await request(app)
        .post("/api/v1/admin/bills/generate")
        .set("Authorization", `Bearer ${adminToken}`)
        .send({
          customerId: CUSTOMER_ID,
          billingMonth: 10,
          billingYear: 2026,
        });

      expect(response.status).toBe(201);
      expect(response.body.success).toBe(true);
      expect(response.body.data.bill).toBeDefined();

      expect(Bill.create).toHaveBeenCalledWith(
        [
          expect.objectContaining({
            customer: CUSTOMER_ID,
            billingMonth: 10,
            billingYear: 2026,
            milkEntries: expect.arrayContaining([
              expect.objectContaining({
                quantity: 1,
                pricePerLitre: 80,
                amount: 80,
              }),
              expect.objectContaining({
                quantity: 0.5,
                pricePerLitre: 80,
                amount: 40,
              }),
            ]),
          }),
        ],
        { session: activeSession }
      );

      expect(activeSession.endSession).toHaveBeenCalled();
    });
  });

  // --------------------------------------------------
  // PAYMENT VALIDATION AND IDEMPOTENCY
  // --------------------------------------------------

  describe("Payment Validation", () => {
    it("should reject a payment with an invalid customer ID", async () => {
      const response = await request(app)
        .post("/api/v1/admin/payments")
        .set("Authorization", `Bearer ${adminToken}`)
        .send({
          customerId: "invalid-id",
          amountReceived: 100,
          paymentMethod: "CASH",
          idempotencyKey: "payment-test-001",
        });

      expect(response.status).toBe(400);
      expect(response.body.success).toBe(false);
      expect(mongoose.startSession).not.toHaveBeenCalled();
    });

    it("should reject a payment without an idempotency key", async () => {
      const response = await request(app)
        .post("/api/v1/admin/payments")
        .set("Authorization", `Bearer ${adminToken}`)
        .send({
          customerId: CUSTOMER_ID,
          amountReceived: 100,
          paymentMethod: "CASH",
        });

      expect(response.status).toBe(400);
      expect(response.body.success).toBe(false);
      expect(mongoose.startSession).not.toHaveBeenCalled();
    });

    it("should reject a zero payment amount", async () => {
      const response = await request(app)
        .post("/api/v1/admin/payments")
        .set("Authorization", `Bearer ${adminToken}`)
        .send({
          customerId: CUSTOMER_ID,
          amountReceived: 0,
          paymentMethod: "CASH",
          idempotencyKey: "payment-test-002",
        });

      expect(response.status).toBe(400);
      expect(response.body.success).toBe(false);
    });

    it("should reject a payment amount with more than two decimal places", async () => {
      const response = await request(app)
        .post("/api/v1/admin/payments")
        .set("Authorization", `Bearer ${adminToken}`)
        .send({
          customerId: CUSTOMER_ID,
          amountReceived: 100.123,
          paymentMethod: "CASH",
          idempotencyKey: "payment-test-003",
        });

      expect(response.status).toBe(400);
      expect(response.body.success).toBe(false);
    });

    it("should reject an invalid payment method", async () => {
      const response = await request(app)
        .post("/api/v1/admin/payments")
        .set("Authorization", `Bearer ${adminToken}`)
        .send({
          customerId: CUSTOMER_ID,
          amountReceived: 100,
          paymentMethod: "BITCOIN",
          idempotencyKey: "payment-test-004",
        });

      expect(response.status).toBe(400);
      expect(response.body.success).toBe(false);
    });

    it("should reject a future payment date", async () => {
      const futureDate = new Date(
        Date.now() + 2 * 24 * 60 * 60 * 1000
      ).toISOString();

      const response = await request(app)
        .post("/api/v1/admin/payments")
        .set("Authorization", `Bearer ${adminToken}`)
        .send({
          customerId: CUSTOMER_ID,
          amountReceived: 100,
          paymentMethod: "CASH",
          paymentDate: futureDate,
          idempotencyKey: "payment-test-005",
        });

      expect(response.status).toBe(400);
      expect(response.body.success).toBe(false);
    });
  });

  describe("Payment Idempotency", () => {
    it("should return the existing payment when the same key is retried", async () => {
      const existingPayment = mockPayment();

      Payment.findOne.mockResolvedValue(existingPayment);

      const response = await request(app)
        .post("/api/v1/admin/payments")
        .set("Authorization", `Bearer ${adminToken}`)
        .send({
          customerId: CUSTOMER_ID,
          amountReceived: 100,
          paymentMethod: "CASH",
          idempotencyKey: "payment-retry-001",
        });

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.replayed).toBe(true);
      expect(Payment.create).not.toHaveBeenCalled();
    });

    it("should reject reuse of an idempotency key for a different payment", async () => {
      const existingPayment = mockPayment({
        amountReceived: 100,
        paymentMethod: "CASH",
      });

      Payment.findOne.mockResolvedValue(existingPayment);

      const response = await request(app)
        .post("/api/v1/admin/payments")
        .set("Authorization", `Bearer ${adminToken}`)
        .send({
          customerId: CUSTOMER_ID,
          amountReceived: 200,
          paymentMethod: "CASH",
          idempotencyKey: "payment-retry-002",
        });

      expect(response.status).toBe(409);
      expect(response.body.success).toBe(false);
      expect(Payment.create).not.toHaveBeenCalled();
    });
  });

  // --------------------------------------------------
  // PAYMENT ALLOCATION AND CUSTOMER CREDIT
  // --------------------------------------------------

  describe("Payment Recording", () => {
    it("should allocate payment to the oldest outstanding bill first", async () => {
      const oldestBill = mockBill({
        _id: "507f1f77bcf86cd799439031",
        balanceDue: 60,
        totalPaid: 0,
      });

      const newerBill = mockBill({
        _id: "507f1f77bcf86cd799439032",
        balanceDue: 100,
        totalPaid: 0,
      });

      Payment.findOne
        .mockResolvedValueOnce(null)
        .mockReturnValueOnce(queryResult(null));

      User.findOne.mockReturnValue(queryResult(customerUser));

      Bill.find.mockReturnValue(
        sortedQueryResult([oldestBill, newerBill])
      );

      Payment.create.mockImplementation(async ([data]) => [
        mockPayment(data),
      ]);

      const response = await request(app)
        .post("/api/v1/admin/payments")
        .set("Authorization", `Bearer ${adminToken}`)
        .send({
          customerId: CUSTOMER_ID,
          amountReceived: 100,
          paymentMethod: "CASH",
          idempotencyKey: "payment-fifo-001",
        });

      expect(response.status).toBe(201);
      expect(response.body.success).toBe(true);

      expect(oldestBill.totalPaid).toBe(60);
      expect(newerBill.totalPaid).toBe(40);

      expect(oldestBill.save).toHaveBeenCalled();
      expect(newerBill.save).toHaveBeenCalled();

      expect(Payment.create).toHaveBeenCalledWith(
        [
          expect.objectContaining({
            amountReceived: 100,
            allocations: [
              {
                bill: oldestBill._id,
                amount: 60,
              },
              {
                bill: newerBill._id,
                amount: 40,
              },
            ],
            unallocatedAmount: 0,
          }),
        ],
        { session: activeSession }
      );
    });

    it("should retain excess payment as customer account credit", async () => {
      const outstandingBill = mockBill({
        balanceDue: 60,
        totalPaid: 0,
      });

      const account = {
        _id: "507f1f77bcf86cd799439041",
        customer: CUSTOMER_ID,
        availableCredit: 0,
        lastTransactionAt: null,
        save: vi.fn().mockResolvedValue(true),
      };

      Payment.findOne
        .mockResolvedValueOnce(null)
        .mockReturnValueOnce(queryResult(null));

      User.findOne.mockReturnValue(queryResult(customerUser));

      Bill.find.mockReturnValue(
        sortedQueryResult([outstandingBill])
      );

      CustomerAccount.findOne.mockReturnValue(
        queryResult(null)
      );

      CustomerAccount.create.mockResolvedValue([account]);

      Payment.create.mockImplementation(async ([data]) => [
        mockPayment(data),
      ]);

      const response = await request(app)
        .post("/api/v1/admin/payments")
        .set("Authorization", `Bearer ${adminToken}`)
        .send({
          customerId: CUSTOMER_ID,
          amountReceived: 100,
          paymentMethod: "UPI",
          idempotencyKey: "payment-credit-001",
        });

      expect(response.status).toBe(201);
      expect(response.body.success).toBe(true);

      expect(outstandingBill.totalPaid).toBe(60);
      expect(account.availableCredit).toBe(40);
      expect(account.save).toHaveBeenCalled();

      expect(CustomerCreditTransaction.create).toHaveBeenCalledWith(
        [
          expect.objectContaining({
            customer: CUSTOMER_ID,
            type: "CREDIT",
            source: "PAYMENT_OVERPAYMENT",
            amount: 40,
          }),
        ],
        { session: activeSession }
      );
    });
  });

  // --------------------------------------------------
  // PAYMENT REVERSAL
  // --------------------------------------------------

  describe("Payment Reversal", () => {
    it("should reject an invalid payment ID", async () => {
      const response = await request(app)
        .patch("/api/v1/admin/payments/invalid-id/reverse")
        .set("Authorization", `Bearer ${adminToken}`)
        .send({
          reason: "Incorrect payment",
        });

      expect(response.status).toBe(400);
      expect(response.body.success).toBe(false);
      expect(mongoose.startSession).not.toHaveBeenCalled();
    });

    it("should reject a reversal without a valid reason", async () => {
      const response = await request(app)
        .patch(`/api/v1/admin/payments/${PAYMENT_ID}/reverse`)
        .set("Authorization", `Bearer ${adminToken}`)
        .send({
          reason: " ",
        });

      expect(response.status).toBe(400);
      expect(response.body.success).toBe(false);
      expect(mongoose.startSession).not.toHaveBeenCalled();
    });

    it("should reverse a payment and restore its bill allocation", async () => {
      const bill = mockBill({
        totalPaid: 100,
        balanceDue: 0,
        status: "PAID",
      });

      const payment = mockPayment({
        allocations: [
          {
            bill: BILL_ID,
            amount: 100,
          },
        ],
        unallocatedAmount: 0,
      });

      Payment.findById.mockReturnValue(
        queryResult(payment)
      );

      Payment.findOne.mockReturnValue(
        sortedQueryResult(payment)
      );

      Bill.findById = vi.fn().mockReturnValue(
        queryResult(bill)
      );

      const response = await request(app)
        .patch(`/api/v1/admin/payments/${PAYMENT_ID}/reverse`)
        .set("Authorization", `Bearer ${adminToken}`)
        .send({
          reason: "Payment entered incorrectly",
        });

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);

      expect(bill.totalPaid).toBe(0);
      expect(bill.save).toHaveBeenCalled();

      expect(payment.status).toBe("REVERSED");
      expect(payment.reversalReason).toBe(
        "Payment entered incorrectly"
      );
      expect(payment.reversedBy).toBe(ADMIN_ID);
      expect(payment.save).toHaveBeenCalled();
    });

    it("should reject reversing an already reversed payment", async () => {
      const payment = mockPayment({
        status: "REVERSED",
      });

      Payment.findById.mockReturnValue(
        queryResult(payment)
      );

      const response = await request(app)
        .patch(`/api/v1/admin/payments/${PAYMENT_ID}/reverse`)
        .set("Authorization", `Bearer ${adminToken}`)
        .send({
          reason: "Duplicate reversal attempt",
        });

      expect(response.status).toBe(409);
      expect(response.body.success).toBe(false);
      expect(payment.save).not.toHaveBeenCalled();
    });

    it("should block reversal when the payment created customer credit", async () => {
      const payment = mockPayment({
        unallocatedAmount: 40,
      });

      Payment.findById.mockReturnValue(
        queryResult(payment)
      );

      Payment.findOne.mockReturnValue(
        sortedQueryResult(payment)
      );

      const response = await request(app)
        .patch(`/api/v1/admin/payments/${PAYMENT_ID}/reverse`)
        .set("Authorization", `Bearer ${adminToken}`)
        .send({
          reason: "Incorrect overpayment",
        });

      expect(response.status).toBe(409);
      expect(response.body.success).toBe(false);
      expect(response.body.message).toContain(
        "credit reversal is supported"
      );

      expect(payment.save).not.toHaveBeenCalled();
    });
  });

  // --------------------------------------------------
  // ADMIN ROLE PROTECTION
  // --------------------------------------------------

  describe("Role Protection", () => {
    it("should reject a customer accessing bill generation", async () => {
      User.findById.mockReturnValue({
        select: vi.fn().mockResolvedValue(customerUser),
      });

      const response = await request(app)
        .post("/api/v1/admin/bills/generate")
        .set("Authorization", `Bearer ${customerToken}`)
        .send({
          customerId: CUSTOMER_ID,
          billingMonth: 10,
          billingYear: 2026,
        });

      expect(response.status).toBe(403);
      expect(response.body.success).toBe(false);
    });

    it("should reject a customer recording a payment", async () => {
      User.findById.mockReturnValue({
        select: vi.fn().mockResolvedValue(customerUser),
      });

      const response = await request(app)
        .post("/api/v1/admin/payments")
        .set("Authorization", `Bearer ${customerToken}`)
        .send({
          customerId: CUSTOMER_ID,
          amountReceived: 100,
          paymentMethod: "CASH",
          idempotencyKey: "customer-payment-001",
        });

      expect(response.status).toBe(403);
      expect(response.body.success).toBe(false);
    });
  });
});
