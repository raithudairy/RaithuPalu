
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

  it("should rate-limit password reset requests after 10 requests from the same IP", async () => {
    const testIp = "198.51.100.42";

    for (let i = 1; i <= 10; i += 1) {
      const response = await request(app)
        .post("/api/v1/auth/forgot-password")
        .set("X-Forwarded-For", testIp)
        .send({ mobile: "123" });

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
    }

    const blockedResponse = await request(app)
      .post("/api/v1/auth/forgot-password")
      .set("X-Forwarded-For", testIp)
      .send({ mobile: "123" });

    expect(blockedResponse.status).toBe(429);
    expect(blockedResponse.body.success).toBe(false);
  });
});
