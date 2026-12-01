
import { beforeEach, describe, expect, it, vi } from "vitest";
import mongoose from "mongoose";

const mocks = vi.hoisted(() => ({
  customer: {
    _id: "507f1f77bcf86cd799439012",
    role: "CUSTOMER",
  },
  milkEntries: [
    {
      _id: "507f1f77bcf86cd799439021",
      deliveryDate: new Date("2025-01-10T00:00:00.000Z"),
      session: "MORNING",
      quantity: 1,
      pricePerLitre: 100,
      amount: 100,
    },
  ],
  adjustments: [],
  account: null,
  createdBill: null,
}));

vi.mock("../models/User.js", () => ({
  default: {
    findOne: vi.fn(() => ({
      session: vi.fn().mockResolvedValue(mocks.customer),
    })),
  },
}));

vi.mock("../models/MilkEntry.js", () => ({
  default: {
    find: vi.fn(() => ({
      sort: vi.fn().mockReturnThis(),
      session: vi.fn().mockResolvedValue(mocks.milkEntries),
    })),
  },
}));

vi.mock("../models/BillAdjustment.js", () => ({
  default: {
    find: vi.fn(() => ({
      sort: vi.fn().mockReturnThis(),
      session: vi.fn().mockResolvedValue(mocks.adjustments),
    })),
  },
}));

vi.mock("../models/CustomerAccount.js", () => ({
  default: {
    findOne: vi.fn(() => ({
      session: vi.fn().mockResolvedValue(mocks.account),
    })),
    create: vi.fn(async ([data]) => {
      mocks.account = {
        _id: "507f1f77bcf86cd799439099",
        availableCredit: data.availableCredit,
        save: vi.fn(async () => {}),
      };

      return [mocks.account];
    }),
  },
}));

vi.mock("../models/CustomerCreditTransaction.js", () => ({
  default: {
    create: vi.fn().mockResolvedValue([]),
  },
}));

vi.mock("../models/Bill.js", () => ({
  default: {
    findOne: vi.fn(() => ({
      session: vi.fn().mockResolvedValue(null),
    })),

    find: vi.fn((filter = {}) => {
      const originalBillIds = filter?._id?.$in;

      const result = Array.isArray(originalBillIds)
        ? originalBillIds.map((_id) => ({ _id }))
        : [];

      return {
        sort: vi.fn().mockReturnThis(),
        select: vi.fn().mockReturnThis(),
        session: vi.fn().mockResolvedValue(result),
        lean: vi.fn().mockResolvedValue(result),
      };
    }),

    create: vi.fn(async ([data]) => {
      const bill = {
        ...data,
        _id: "507f1f77bcf86cd799439088",
        totalPaid: 0,
        creditApplied: 0,

        recalculate() {
          this.milkCharges = this.milkEntries.reduce(
            (sum, entry) => sum + entry.amount,
            0
          );

          const net =
            this.milkCharges + this.adjustmentTotal;

          this.periodAmountDue = Math.max(0, net);
          this.creditGenerated = Math.max(0, -net);

          this.statementTotalDue =
            this.openingBalanceSnapshot + this.periodAmountDue;

          this.balanceDue = Math.max(
            0,
            this.periodAmountDue -
              this.totalPaid -
              this.creditApplied
          );
        },

        async save() {
          this.recalculate();
        },
      };

      bill.recalculate();
      mocks.createdBill = bill;

      return [bill];
    }),
  },
}));

vi.mock("../services/notificationService.js", () => ({
  notifyCustomer: vi.fn().mockResolvedValue(null),
  notifyAdmins: vi.fn().mockResolvedValue([]),
}));

import User from "../models/User.js";
import MilkEntry from "../models/MilkEntry.js";
import Bill from "../models/Bill.js";
import BillAdjustment from "../models/BillAdjustment.js";
import CustomerAccount from "../models/CustomerAccount.js";
import CustomerCreditTransaction from "../models/CustomerCreditTransaction.js";
import { notifyCustomer } from "../services/notificationService.js";
import { generateMonthlyBill } from "../controllers/billController.js";

const ADMIN_ID = "507f1f77bcf86cd799439001";
const CUSTOMER_ID = "507f1f77bcf86cd799439012";

const makeAdjustment = (type, amount, id) => ({
  _id: id,
  originalBill: "507f1f77bcf86cd799439040",
  type,
  amount,
  reason: `Test ${type.toLowerCase()} adjustment`,
  save: vi.fn().mockResolvedValue(true),
});

const createResponse = () => {
  const res = {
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

  return res;
};

const runBillGeneration = async () => {
  const req = {
    body: {
      customerId: CUSTOMER_ID,
      billingMonth: 1,
      billingYear: 2025,
    },
    user: {
      _id: ADMIN_ID,
    },
  };

  const res = createResponse();

  await generateMonthlyBill(req, res);

  return res;
};

describe("Monthly bill adjustment accounting", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    notifyCustomer.mockResolvedValue(null);

    mocks.milkEntries = [
      {
        _id: "507f1f77bcf86cd799439021",
        deliveryDate: new Date("2025-01-10T00:00:00.000Z"),
        session: "MORNING",
        quantity: 1,
        pricePerLitre: 100,
        amount: 100,
      },
    ];

    mocks.adjustments = [];
    mocks.account = null;
    mocks.createdBill = null;

    vi.spyOn(mongoose, "startSession").mockResolvedValue({
      withTransaction: async (callback) => callback(),
      endSession: vi.fn().mockResolvedValue(true),
    });
  });

  it(
    "should calculate excess credit correctly when credit is larger than milk charges and debit",
    async () => {
      mocks.adjustments = [
        makeAdjustment(
          "CREDIT",
          200,
          "507f1f77bcf86cd799439031"
        ),
        makeAdjustment(
          "DEBIT",
          50,
          "507f1f77bcf86cd799439032"
        ),
      ];

      const res = await runBillGeneration();

      expect(res.statusCode).toBe(201);
      expect(res.body.success).toBe(true);

      expect(mocks.createdBill.periodAmountDue).toBe(0);
      expect(mocks.createdBill.balanceDue).toBe(0);

      expect(mocks.account.availableCredit).toBe(50);
      expect(res.body.data.creditSummary.remainingCredit).toBe(50);
    }
  );

  it(
    "should leave the correct balance when credit is smaller than total charges",
    async () => {
      mocks.adjustments = [
        makeAdjustment(
          "CREDIT",
          50,
          "507f1f77bcf86cd799439033"
        ),
        makeAdjustment(
          "DEBIT",
          30,
          "507f1f77bcf86cd799439034"
        ),
      ];

      const res = await runBillGeneration();

      expect(res.statusCode).toBe(201);
      expect(mocks.createdBill.periodAmountDue).toBe(80);
      expect(mocks.createdBill.balanceDue).toBe(80);
      expect(mocks.account).toBeNull();
    }
  );

  it(
    "should not create excess credit when debit exceeds the credit adjustment",
    async () => {
      mocks.adjustments = [
        makeAdjustment(
          "CREDIT",
          150,
          "507f1f77bcf86cd799439035"
        ),
        makeAdjustment(
          "DEBIT",
          100,
          "507f1f77bcf86cd799439036"
        ),
      ];

      const res = await runBillGeneration();

      expect(res.statusCode).toBe(201);
      expect(mocks.createdBill.periodAmountDue).toBe(50);
      expect(mocks.createdBill.balanceDue).toBe(50);
      expect(mocks.account).toBeNull();
    }
  );

  it(
    "should preserve individual credit remainders across multiple credit adjustments",
    async () => {
      mocks.adjustments = [
        makeAdjustment(
          "CREDIT",
          80,
          "507f1f77bcf86cd799439037"
        ),
        makeAdjustment(
          "CREDIT",
          100,
          "507f1f77bcf86cd799439038"
        ),
        makeAdjustment(
          "DEBIT",
          20,
          "507f1f77bcf86cd799439039"
        ),
      ];

      const res = await runBillGeneration();

      expect(res.statusCode).toBe(201);

      // Total charges: ₹100 + ₹20 = ₹120.
      // Total credits: ₹180.
      // Excess customer credit: ₹60.
      expect(mocks.createdBill.periodAmountDue).toBe(0);
      expect(mocks.createdBill.balanceDue).toBe(0);
      expect(mocks.account.availableCredit).toBe(60);

      expect(mocks.adjustments[0].appliedAmount).toBe(80);
      expect(mocks.adjustments[0].creditRemainder).toBe(0);

      expect(mocks.adjustments[1].appliedAmount).toBe(40);
      expect(mocks.adjustments[1].creditRemainder).toBe(60);

      expect(CustomerCreditTransaction.create).toHaveBeenCalled();
    }
  );
});
