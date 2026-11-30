
import { describe, it, expect } from "vitest";
import request from "supertest";
import app from "../app.js";

// Test-only secret. Never use this in production.
process.env.JWT_SECRET = "raithu-palu-test-secret-only";

describe("Raithu Palu API - Basic Tests", () => {
  it("should return HTTP 200 for the health endpoint", async () => {
    const response = await request(app)
      .get("/api/v1/health");

    expect(response.status).toBe(200);
    expect(response.body.success).toBe(true);
    expect(response.body.message).toBe(
      "Raithu Palu API is running."
    );
    expect(["Connected", "Disconnected"]).toContain(
      response.body.database
    );
  });

  it("should reject admin access without an authentication token", async () => {
    const response = await request(app)
      .get("/api/v1/admin/me");

    expect(response.status).toBe(401);
    expect(response.body.success).toBe(false);
  });

  it("should reject customer access without an authentication token", async () => {
    const response = await request(app)
      .get("/api/v1/customer/me");

    expect(response.status).toBe(401);
    expect(response.body.success).toBe(false);
  });

  it("should reject admin dashboard access without a token", async () => {
    const response = await request(app)
      .get("/api/v1/admin/dashboard");

    expect(response.status).toBe(401);
    expect(response.body.success).toBe(false);
  });

  it("should reject customer dashboard access without a token", async () => {
    const response = await request(app)
      .get("/api/v1/customer/dashboard");

    expect(response.status).toBe(401);
    expect(response.body.success).toBe(false);
  });

  it("should reject invalid authentication tokens", async () => {
    const response = await request(app)
      .get("/api/v1/admin/me")
      .set("Authorization", "Bearer invalid-token");

    expect(response.status).toBe(401);
    expect(response.body.success).toBe(false);
  });
});
