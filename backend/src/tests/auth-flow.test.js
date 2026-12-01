
import { describe, it, expect, beforeEach, vi } from "vitest";
import request from "supertest";
import mongoose from "mongoose";

vi.mock("../models/User.js", () => ({
  default: {
    findOne: vi.fn(),
    create: vi.fn(),
  },
}));

vi.mock("../models/CustomerAccount.js", () => ({
  default: {
    create: vi.fn(),
  },
}));

import User from "../models/User.js";
import CustomerAccount from "../models/CustomerAccount.js";
import app from "../app.js";

process.env.JWT_SECRET = "raithu-palu-test-secret-only";

let startSessionSpy;

const mockSession = {
  withTransaction: vi.fn(async (callback) => callback()),
  endSession: vi.fn().mockResolvedValue(undefined),
};

const customerData = {
  fullName: "Test Customer",
  mobile: "9876543211",
  password: "TestPass123",
  confirmPassword: "TestPass123",
};

const mockCustomer = (overrides = {}) => ({
  _id: "507f1f77bcf86cd799439012",
  fullName: "Test Customer",
  mobile: "9876543211",
  email: undefined,
  role: "CUSTOMER",
  status: "ACTIVE",
  comparePassword: vi.fn().mockResolvedValue(true),
  ...overrides,
});

const mockUserQuery = (result) => ({
  session: vi.fn().mockResolvedValue(result),
});

describe("Raithu Palu API - Registration and Login Tests", () => {
  beforeEach(() => {
  vi.clearAllMocks();

  startSessionSpy = vi
    .spyOn(mongoose.connection, "startSession")
    .mockResolvedValue(mockSession);

  mockSession.withTransaction.mockImplementation(
    async (callback) => callback()
  );

  mockSession.endSession.mockResolvedValue(undefined);
});

  describe("Customer Registration", () => {
    it("should register a customer successfully", async () => {
      const customer = mockCustomer();

      User.findOne.mockReturnValue(mockUserQuery(null));
      User.create.mockResolvedValue([customer]);
      CustomerAccount.create.mockResolvedValue([
        {
          customer: customer._id,
          availableCredit: 0,
          currency: "INR",
        },
      ]);

      const response = await request(app)
        .post("/api/v1/auth/register")
        .send(customerData);

      expect(response.status).toBe(201);
      expect(response.body.success).toBe(true);
      expect(response.body.token).toBeDefined();
      expect(response.body.user.role).toBe("CUSTOMER");
      expect(response.body.user.status).toBe("ACTIVE");
      expect(response.body.user.password).toBeUndefined();

      expect(User.findOne).toHaveBeenCalledWith({
        mobile: "9876543211",
      });

      expect(User.create).toHaveBeenCalledWith(
        [
          expect.objectContaining({
            fullName: "Test Customer",
            mobile: "9876543211",
            role: "CUSTOMER",
            status: "ACTIVE",
          }),
        ],
        { session: mockSession }
      );

      expect(CustomerAccount.create).toHaveBeenCalledWith(
        [
          expect.objectContaining({
            customer: customer._id,
            availableCredit: 0,
            currency: "INR",
          }),
        ],
        { session: mockSession }
      );

      expect(mockSession.endSession).toHaveBeenCalled();
    });

    it("should reject registration with missing required fields", async () => {
      const response = await request(app)
        .post("/api/v1/auth/register")
        .send({
          fullName: "Test Customer",
          mobile: "9876543211",
        });

      expect(response.status).toBe(400);
      expect(response.body.success).toBe(false);
      expect(User.create).not.toHaveBeenCalled();
      expect(startSessionSpy).not.toHaveBeenCalled();
    });

    it("should reject an invalid mobile number", async () => {
      const response = await request(app)
        .post("/api/v1/auth/register")
        .send({
          ...customerData,
          mobile: "12345",
        });

      expect(response.status).toBe(400);
      expect(response.body.success).toBe(false);
      expect(User.create).not.toHaveBeenCalled();
    });

    it("should reject a password shorter than 8 characters", async () => {
      const response = await request(app)
        .post("/api/v1/auth/register")
        .send({
          ...customerData,
          password: "short",
          confirmPassword: "short",
        });

      expect(response.status).toBe(400);
      expect(response.body.success).toBe(false);
      expect(User.create).not.toHaveBeenCalled();
    });

    it("should reject mismatched passwords", async () => {
      const response = await request(app)
        .post("/api/v1/auth/register")
        .send({
          ...customerData,
          confirmPassword: "DifferentPass123",
        });

      expect(response.status).toBe(400);
      expect(response.body.success).toBe(false);
      expect(User.create).not.toHaveBeenCalled();
    });

    it("should reject an already registered mobile number", async () => {
      User.findOne.mockReturnValue(
        mockUserQuery(mockCustomer())
      );

      const response = await request(app)
        .post("/api/v1/auth/register")
        .send(customerData);

      expect(response.status).toBe(409);
      expect(response.body.success).toBe(false);
      expect(User.create).not.toHaveBeenCalled();
      expect(CustomerAccount.create).not.toHaveBeenCalled();
      expect(mockSession.endSession).toHaveBeenCalled();
    });
  });

  describe("User Login", () => {
    it("should log in a customer with valid credentials", async () => {
      const user = mockCustomer();

      User.findOne.mockReturnValue({
        select: vi.fn().mockResolvedValue(user),
      });

      const response = await request(app)
        .post("/api/v1/auth/login")
        .send({
          mobile: "9876543211",
          password: "TestPass123",
        });

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.token).toBeDefined();
      expect(response.body.user.role).toBe("CUSTOMER");
      expect(user.comparePassword).toHaveBeenCalledWith("TestPass123");
    });

    it("should reject login with an incorrect password", async () => {
      const user = mockCustomer({
        comparePassword: vi.fn().mockResolvedValue(false),
      });

      User.findOne.mockReturnValue({
        select: vi.fn().mockResolvedValue(user),
      });

      const response = await request(app)
        .post("/api/v1/auth/login")
        .send({
          mobile: "9876543211",
          password: "WrongPass123",
        });

      expect(response.status).toBe(401);
      expect(response.body.success).toBe(false);
    });

    it("should reject login when the mobile number is not registered", async () => {
      User.findOne.mockReturnValue({
        select: vi.fn().mockResolvedValue(null),
      });

      const response = await request(app)
        .post("/api/v1/auth/login")
        .send({
          mobile: "9876543211",
          password: "TestPass123",
        });

      expect(response.status).toBe(401);
      expect(response.body.success).toBe(false);
    });

    it("should reject login for an inactive account", async () => {
      const user = mockCustomer({
        status: "INACTIVE",
      });

      User.findOne.mockReturnValue({
        select: vi.fn().mockResolvedValue(user),
      });

      const response = await request(app)
        .post("/api/v1/auth/login")
        .send({
          mobile: "9876543211",
          password: "TestPass123",
        });

      expect(response.status).toBe(403);
      expect(response.body.success).toBe(false);
    });
  });
});
