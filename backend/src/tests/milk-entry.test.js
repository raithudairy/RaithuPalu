
import { describe, it, expect, beforeEach, vi } from "vitest";
import request from "supertest";
import jwt from "jsonwebtoken";

vi.mock("../models/User.js", () => ({
  default: {
    findById: vi.fn(),
    findOne: vi.fn()
  }
}));

vi.mock("../models/MilkEntry.js", () => ({
  default: {
    create: vi.fn(),
    find: vi.fn(),
    countDocuments: vi.fn(),
    aggregate: vi.fn(),
    findById: vi.fn()
  }
}));

vi.mock("../services/notificationService.js", () => ({
  notifyCustomer: vi.fn().mockResolvedValue(null),
  notifyAdmins: vi.fn().mockResolvedValue([]),
}));

import User from "../models/User.js";
import MilkEntry from "../models/MilkEntry.js";
import { notifyCustomer } from "../services/notificationService.js";
import app from "../app.js";

process.env.JWT_SECRET = "raithu-palu-test-secret-only";

const ADMIN_ID = "507f1f77bcf86cd799439011";
const CUSTOMER_ID = "507f1f77bcf86cd799439012";
const ENTRY_ID = "507f1f77bcf86cd799439013";

const today = new Date().toISOString().slice(0, 10);

const adminUser = {
  _id: ADMIN_ID,
  fullName: "Test Admin",
  mobile: "9876543210",
  role: "ADMIN",
  status: "ACTIVE",
  tokenVersion: 0
};

const customerUser = {
  _id: CUSTOMER_ID,
  fullName: "Test Customer",
  mobile: "9876543211",
  role: "CUSTOMER",
  status: "ACTIVE",
  milkSchedule: {
    morning: 1,
    evening: 0.5
  },
  tokenVersion: 0
};

const createToken = (userId) =>
  jwt.sign(
    { userId, tokenVersion: 0 },
    process.env.JWT_SECRET,
    { expiresIn: "1h" }
  );

const adminToken = createToken(ADMIN_ID);
const customerToken = createToken(CUSTOMER_ID);

const mockEntry = (overrides = {}) => ({
  _id: ENTRY_ID,
  customer: CUSTOMER_ID,
  deliveryDate: new Date(`${today}T00:00:00.000Z`),
  session: "MORNING",
  quantity: 1,
  pricePerLitre: 80,
  amount: 80,
  createdBy: ADMIN_ID,
  correctionHistory: [],
  isDeleted: false,
  save: vi.fn().mockResolvedValue(true),
  ...overrides
});

describe("Raithu Palu API - Milk Entry Tests", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    User.findById.mockReturnValue({
      select: vi.fn().mockResolvedValue(adminUser)
    });
    notifyCustomer.mockResolvedValue(null);
    User.findOne.mockResolvedValue(customerUser);
  });

  describe("Create Milk Entry", () => {
    it("should create a Morning milk entry successfully", async () => {
      MilkEntry.create.mockResolvedValue(mockEntry());

      const response = await request(app)
        .post("/api/v1/admin/milk-entries")
        .set("Authorization", `Bearer ${adminToken}`)
        .send({
          customerId: CUSTOMER_ID,
          deliveryDate: today,
          session: "MORNING",
          quantity: 1,
          pricePerLitre: 80
        });

      expect(response.status).toBe(201);
      expect(response.body.success).toBe(true);
      expect(response.body.data.quantity).toBe(1);
      expect(response.body.data.amount).toBe(80);
      expect(MilkEntry.create).toHaveBeenCalled();
    });

    it("should use the customer's Morning schedule when quantity is omitted", async () => {
      MilkEntry.create.mockResolvedValue(
        mockEntry({ quantity: 1, amount: 80 })
      );

      const response = await request(app)
        .post("/api/v1/admin/milk-entries")
        .set("Authorization", `Bearer ${adminToken}`)
        .send({
          customerId: CUSTOMER_ID,
          deliveryDate: today,
          session: "MORNING"
        });

      expect(response.status).toBe(201);

      expect(MilkEntry.create).toHaveBeenCalledWith(
        expect.objectContaining({
          quantity: 1,
          pricePerLitre: 80
        })
      );
    });

    it("should allow an explicit quantity to override the customer's schedule", async () => {
      MilkEntry.create.mockResolvedValue(
        mockEntry({ quantity: 1.5, amount: 120 })
      );

      const response = await request(app)
        .post("/api/v1/admin/milk-entries")
        .set("Authorization", `Bearer ${adminToken}`)
        .send({
          customerId: CUSTOMER_ID,
          deliveryDate: today,
          session: "MORNING",
          quantity: 1.5
        });

      expect(response.status).toBe(201);

      expect(MilkEntry.create).toHaveBeenCalledWith(
        expect.objectContaining({
          quantity: 1.5
        })
      );
    });

    it("should reject a duplicate milk entry", async () => {
      MilkEntry.create.mockRejectedValue({
        code: 11000
      });

      const response = await request(app)
        .post("/api/v1/admin/milk-entries")
        .set("Authorization", `Bearer ${adminToken}`)
        .send({
          customerId: CUSTOMER_ID,
          deliveryDate: today,
          session: "MORNING",
          quantity: 1
        });

      expect(response.status).toBe(409);
      expect(response.body.success).toBe(false);
    });

    it("should reject a future delivery date", async () => {
      const futureDate = new Date(
        Date.now() + 2 * 24 * 60 * 60 * 1000
      ).toISOString().slice(0, 10);

      const response = await request(app)
        .post("/api/v1/admin/milk-entries")
        .set("Authorization", `Bearer ${adminToken}`)
        .send({
          customerId: CUSTOMER_ID,
          deliveryDate: futureDate,
          session: "MORNING",
          quantity: 1
        });

      expect(response.status).toBe(400);
      expect(MilkEntry.create).not.toHaveBeenCalled();
    });

    it("should reject an invalid milk quantity", async () => {
      const response = await request(app)
        .post("/api/v1/admin/milk-entries")
        .set("Authorization", `Bearer ${adminToken}`)
        .send({
          customerId: CUSTOMER_ID,
          deliveryDate: today,
          session: "MORNING",
          quantity: 3
        });

      expect(response.status).toBe(400);
      expect(MilkEntry.create).not.toHaveBeenCalled();
    });

    it("should reject creation when the customer has no schedule and quantity is omitted", async () => {
      User.findOne.mockResolvedValue({
        ...customerUser,
        milkSchedule: {
          morning: null,
          evening: null
        }
      });

      const response = await request(app)
        .post("/api/v1/admin/milk-entries")
        .set("Authorization", `Bearer ${adminToken}`)
        .send({
          customerId: CUSTOMER_ID,
          deliveryDate: today,
          session: "MORNING"
        });

      expect(response.status).toBe(400);
      expect(MilkEntry.create).not.toHaveBeenCalled();
    });
  });

  describe("List and Summary", () => {
    it("should exclude deleted entries from the milk-entry list", async () => {
      const query = {
        populate: vi.fn(),
        sort: vi.fn(),
        skip: vi.fn(),
        limit: vi.fn()
      };

      query.populate.mockReturnValue(query);
      query.sort.mockReturnValue(query);
      query.skip.mockReturnValue(query);
      query.limit.mockResolvedValue([]);

      MilkEntry.find.mockReturnValue(query);
      MilkEntry.countDocuments.mockResolvedValue(0);

      const response = await request(app)
        .get("/api/v1/admin/milk-entries")
        .set("Authorization", `Bearer ${adminToken}`);

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);

      expect(MilkEntry.find).toHaveBeenCalledWith(
        expect.objectContaining({
          isDeleted: { $ne: true }
        })
      );
    });

    it("should return a daily summary", async () => {
      MilkEntry.aggregate.mockResolvedValue([
        {
          morningQuantity: 2,
          eveningQuantity: 1,
          totalQuantity: 3,
          customersServed: 2
        }
      ]);

      const response = await request(app)
        .get(`/api/v1/admin/milk-entries/daily-summary?date=${today}`)
        .set("Authorization", `Bearer ${adminToken}`);

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data.totalQuantity).toBe(3);
      expect(MilkEntry.aggregate).toHaveBeenCalledWith(
        expect.arrayContaining([
          expect.objectContaining({
            $match: expect.objectContaining({
              isDeleted: { $ne: true }
            })
          })
        ])
      );
    });
  });

  describe("Edit and Delete Milk Entry", () => {
    it("should reject an edit without a correction reason", async () => {
      const response = await request(app)
        .patch(`/api/v1/admin/milk-entries/${ENTRY_ID}`)
        .set("Authorization", `Bearer ${adminToken}`)
        .send({
          quantity: 1.5
        });

      expect(response.status).toBe(400);
      expect(MilkEntry.findById).not.toHaveBeenCalled();
    });

    it("should edit an entry and record correction history", async () => {
      const entry = mockEntry();
      MilkEntry.findById.mockResolvedValue(entry);

      const response = await request(app)
        .patch(`/api/v1/admin/milk-entries/${ENTRY_ID}`)
        .set("Authorization", `Bearer ${adminToken}`)
        .send({
          quantity: 1.5,
          reason: "Corrected quantity after verification"
        });

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(entry.quantity).toBe(1.5);
      expect(entry.correctionHistory).toHaveLength(1);
      expect(entry.correctionHistory[0].reason).toBe(
        "Corrected quantity after verification"
      );
      expect(entry.save).toHaveBeenCalled();
    });

    it("should soft-delete an entry and preserve its record", async () => {
      const entry = mockEntry();
      MilkEntry.findById.mockResolvedValue(entry);

      const response = await request(app)
        .delete(`/api/v1/admin/milk-entries/${ENTRY_ID}`)
        .set("Authorization", `Bearer ${adminToken}`)
        .send({
          reason: "Entry created by mistake"
        });

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(entry.isDeleted).toBe(true);
      expect(entry.deletionReason).toBe("Entry created by mistake");
      expect(entry.deletedBy).toBe(ADMIN_ID);
      expect(entry.save).toHaveBeenCalled();
    });
  });

  describe("Role Protection", () => {
    it("should reject a Customer accessing Admin milk-entry endpoints", async () => {
      User.findById.mockReturnValue({
        select: vi.fn().mockResolvedValue(customerUser)
      });

      const response = await request(app)
        .get("/api/v1/admin/milk-entries")
        .set("Authorization", `Bearer ${customerToken}`);

      expect(response.status).toBe(403);
      expect(response.body.success).toBe(false);
    });
  });
});
