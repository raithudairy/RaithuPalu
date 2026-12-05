
import { describe, it, expect, beforeEach, vi } from "vitest";
import request from "supertest";
import jwt from "jsonwebtoken";

vi.mock("../models/User.js", () => ({
  default: {
    findById: vi.fn()
  }
}));

import User from "../models/User.js";
import app from "../app.js";

process.env.JWT_SECRET = "raithu-palu-test-secret-only";

const ADMIN_ID = "507f1f77bcf86cd799439011";
const CUSTOMER_ID = "507f1f77bcf86cd799439012";
const INACTIVE_ID = "507f1f77bcf86cd799439013";

const createToken = (userId, expiresIn = "1h", tokenVersion = 0) => {
  return jwt.sign(
    { userId, tokenVersion },
    process.env.JWT_SECRET,
    { expiresIn }
  );
};

const createUser = (id, role, status = "ACTIVE", tokenVersion = 0) => ({
  _id: id,
  fullName: role === "ADMIN" ? "Test Admin" : "Test Customer",
  mobile: role === "ADMIN" ? "9876543210" : "9876543211",
  role,
  status,
  tokenVersion
});

const mockAuthenticatedUser = (user) => {
  User.findById.mockReturnValue({
    select: vi.fn().mockResolvedValue(user)
  });
};

describe("Raithu Palu API - Authentication and Role Tests", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("should allow an authenticated Admin to access Admin endpoints", async () => {
    mockAuthenticatedUser(createUser(ADMIN_ID, "ADMIN"));

    const token = createToken(ADMIN_ID);

    const response = await request(app)
      .get("/api/v1/admin/me")
      .set("Authorization", `Bearer ${token}`);

    expect(response.status).toBe(200);
    expect(response.body.success).toBe(true);
    expect(response.body.user.role).toBe("ADMIN");
  });

  it("should allow an authenticated Customer to access Customer endpoints", async () => {
    mockAuthenticatedUser(createUser(CUSTOMER_ID, "CUSTOMER"));

    const token = createToken(CUSTOMER_ID);

    const response = await request(app)
      .get("/api/v1/customer/me")
      .set("Authorization", `Bearer ${token}`);

    expect(response.status).toBe(200);
    expect(response.body.success).toBe(true);
    expect(response.body.user.role).toBe("CUSTOMER");
  });

  it("should reject a Customer accessing Admin endpoints", async () => {
    mockAuthenticatedUser(createUser(CUSTOMER_ID, "CUSTOMER"));

    const token = createToken(CUSTOMER_ID);

    const response = await request(app)
      .get("/api/v1/admin/me")
      .set("Authorization", `Bearer ${token}`);

    expect(response.status).toBe(403);
    expect(response.body.success).toBe(false);
  });

  it("should reject an Admin accessing Customer endpoints", async () => {
    mockAuthenticatedUser(createUser(ADMIN_ID, "ADMIN"));

    const token = createToken(ADMIN_ID);

    const response = await request(app)
      .get("/api/v1/customer/me")
      .set("Authorization", `Bearer ${token}`);

    expect(response.status).toBe(403);
    expect(response.body.success).toBe(false);
  });

  it("should reject an inactive account", async () => {
    mockAuthenticatedUser(
      createUser(INACTIVE_ID, "CUSTOMER", "INACTIVE")
    );

    const token = createToken(INACTIVE_ID);

    const response = await request(app)
      .get("/api/v1/customer/me")
      .set("Authorization", `Bearer ${token}`);

    expect(response.status).toBe(403);
    expect(response.body.success).toBe(false);
  });

  it("should reject an expired token", async () => {
    const token = createToken(ADMIN_ID, "-1s");

    const response = await request(app)
      .get("/api/v1/admin/me")
      .set("Authorization", `Bearer ${token}`);

    expect(response.status).toBe(401);
    expect(response.body.success).toBe(false);
  });

  it("should reject a token when the user account does not exist", async () => {
    User.findById.mockReturnValue({
      select: vi.fn().mockResolvedValue(null)
    });

    const token = createToken("507f1f77bcf86cd799439014");

    const response = await request(app)
      .get("/api/v1/admin/me")
      .set("Authorization", `Bearer ${token}`);

    expect(response.status).toBe(401);
    expect(response.body.success).toBe(false);
  });

  it("should reject a token without a tokenVersion claim", async () => {
    mockAuthenticatedUser(createUser(ADMIN_ID, "ADMIN"));

    const legacyToken = jwt.sign(
      { userId: ADMIN_ID },
      process.env.JWT_SECRET,
      { expiresIn: "1h" }
    );

    const response = await request(app)
      .get("/api/v1/admin/me")
      .set("Authorization", `Bearer ${legacyToken}`);

    expect(response.status).toBe(401);
    expect(response.body.success).toBe(false);
  });

  it("should reject a token with an outdated tokenVersion", async () => {
    mockAuthenticatedUser(createUser(ADMIN_ID, "ADMIN", "ACTIVE", 1));

    const oldToken = createToken(ADMIN_ID, "1h", 0);

    const response = await request(app)
      .get("/api/v1/admin/me")
      .set("Authorization", `Bearer ${oldToken}`);

    expect(response.status).toBe(401);
    expect(response.body.success).toBe(false);
  });
});
