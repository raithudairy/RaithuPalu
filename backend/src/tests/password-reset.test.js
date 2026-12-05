
import { describe, it, expect, beforeEach, vi } from "vitest";
// Test-only secret. Never use this in production.
process.env.PASSWORD_RESET_SECRET =
  "password-reset-test-secret-32-characters-minimum";
import request from "supertest";
import mongoose from "mongoose";
import crypto from "node:crypto";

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

vi.mock("../models/PasswordReset.js", () => ({
  default: {
    findOne: vi.fn(),
    findOneAndUpdate: vi.fn(),
    updateOne: vi.fn(),
    findOneAndDelete: vi.fn(),
  },
}));

vi.mock("../services/emailService.js", () => ({
  sendPasswordResetCode: vi.fn(),
}));

import User from "../models/User.js";
import PasswordReset from "../models/PasswordReset.js";
import { sendPasswordResetCode } from "../services/emailService.js";
import app from "../app.js";

process.env.JWT_SECRET = "raithu-palu-test-secret-only";

const MOBILE = "9876543211";
const EMAIL = "customer@example.com";
const USER_ID = "507f1f77bcf86cd799439012";
const PASSWORD = "OldPassword123";
const NEW_PASSWORD = "NewPassword123";

let requestCounter = 1;
let mockSession;

const hashCode = (code) =>
  crypto
    .createHmac(
      "sha256",
      process.env.PASSWORD_RESET_SECRET
    )
    .update(code)
    .digest("hex");

const hashToken = (token) =>
  crypto.createHash("sha256").update(token).digest("hex");

const makeUser = (overrides = {}) => ({
  _id: USER_ID,
  fullName: "Test Customer",
  mobile: MOBILE,
  email: EMAIL,
  emailVerified: true,
  role: "CUSTOMER",
  status: "ACTIVE",
  tokenVersion: 0,
  password: PASSWORD,
  comparePassword: vi.fn().mockResolvedValue(false),
  save: vi.fn().mockResolvedValue(undefined),
  ...overrides,
});

const makeChallenge = (overrides = {}) => ({
  _id: "507f1f77bcf86cd799439099",
  user: USER_ID,
  codeHash: hashCode("123456"),
  expiresAt: new Date(Date.now() + 5 * 60_000),
  attempts: 0,
  lastSentAt: new Date(Date.now() - 61_000),
  deliveryStatus: "ACTIVE",
  resetTokenHash: undefined,
  resetTokenExpiresAt: undefined,
  cleanupAt: new Date(Date.now() + 5 * 60_000),
  ...overrides,
});

const mockSelectQuery = (result) => ({
  select: vi.fn().mockResolvedValue(result),
});

const mockTransactionalUserQuery = (result) => {
  const sessionQuery = {
    session: vi.fn().mockResolvedValue(result),
  };

  return {
    select: vi.fn().mockReturnValue(sessionQuery),
  };
};

const mockSessionQuery = (result) => ({
  session: vi.fn().mockResolvedValue(result),
});

const post = (path) => {
  const ip = `10.20.${Math.floor(requestCounter / 250)}.${(requestCounter++ % 250) + 1}`;

  return request(app)
    .post(path)
    .set("X-Forwarded-For", ip);
};

describe("Password Reset API", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    mockSession = {
      withTransaction: vi.fn(async (callback) => callback()),
      endSession: vi.fn().mockResolvedValue(undefined),
    };

    vi.spyOn(mongoose, "startSession").mockResolvedValue(mockSession);

    sendPasswordResetCode.mockResolvedValue({
      success: true,
    });

    PasswordReset.findOneAndUpdate.mockResolvedValue({});
    PasswordReset.updateOne.mockResolvedValue({
      matchedCount: 1,
      modifiedCount: 1,
    });
  });

  describe("Forgot Password", () => {
    it("should send an OTP to an active customer with a verified email", async () => {
      const user = makeUser();
      const reservation = {
        _id: "507f1f77bcf86cd799439099",
      };

      User.findOne.mockReturnValue(mockSelectQuery(user));

      PasswordReset.findOneAndUpdate.mockResolvedValueOnce(
        reservation
      );

      const response = await post(
        "/api/v1/auth/forgot-password"
      ).send({
        mobile: MOBILE,
      });

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);

      expect(User.findOne).toHaveBeenCalledWith({
        mobile: MOBILE,
        role: "CUSTOMER",
        status: "ACTIVE",
        emailVerified: true,
        email: { $exists: true, $ne: "" },
      });

      expect(sendPasswordResetCode).toHaveBeenCalledTimes(1);

      expect(sendPasswordResetCode).toHaveBeenCalledWith(
        EMAIL,
        expect.stringMatching(/^\d{6}$/)
      );

      expect(PasswordReset.findOneAndUpdate).toHaveBeenCalledTimes(1);

      const reservationUpdate =
        PasswordReset.findOneAndUpdate.mock.calls[0][1];

      expect(reservationUpdate.$set.codeHash).toMatch(
        /^[a-f0-9]{64}$/
      );

      expect(reservationUpdate.$set.attempts).toBe(0);
      expect(reservationUpdate.$set.deliveryStatus).toBe("PENDING");
      expect(reservationUpdate.$set.deliveryAttemptId).toBeTruthy();
      expect(reservationUpdate.$unset.resetTokenHash).toBe(1);

      expect(PasswordReset.updateOne).toHaveBeenCalledWith(
        {
          _id: reservation._id,
          deliveryAttemptId:
            reservationUpdate.$set.deliveryAttemptId,
          deliveryStatus: "PENDING",
          codeHash: reservationUpdate.$set.codeHash,
        },
        {
          $set: {
            deliveryStatus: "ACTIVE",
          },
          $unset: {
            deliveryAttemptId: 1,
          },
        }
      );
    });

    it("should retry activation after a temporary database failure", async () => {
      const reservation = {
        _id: "507f1f77bcf86cd799439099",
      };

      User.findOne.mockReturnValue(
        mockSelectQuery(makeUser())
      );

      PasswordReset.findOneAndUpdate.mockResolvedValueOnce(
        reservation
      );

      const activationError = new Error(
        "Temporary database failure"
      );

      PasswordReset.updateOne
        .mockRejectedValueOnce(activationError)
        .mockResolvedValueOnce({
          matchedCount: 1,
          modifiedCount: 1,
        });

      const consoleError = vi
        .spyOn(console, "error")
        .mockImplementation(() => {});

      try {
        const response = await post(
          "/api/v1/auth/forgot-password"
        ).send({
          mobile: MOBILE,
        });

        expect(response.status).toBe(200);
        expect(response.body.success).toBe(true);

        expect(sendPasswordResetCode).toHaveBeenCalledTimes(1);
        expect(PasswordReset.updateOne).toHaveBeenCalledTimes(2);

        expect(
          PasswordReset.updateOne.mock.calls[0]
        ).toEqual(PasswordReset.updateOne.mock.calls[1]);

        expect(consoleError).toHaveBeenCalledWith(
          "OTP activation attempt 1 failed:",
          "Temporary database failure"
        );
      } finally {
        consoleError.mockRestore();
      }
    });

    it("should log a critical error when all three activation attempts fail", async () => {
      const reservation = {
        _id: "507f1f77bcf86cd799439099",
      };

      User.findOne.mockReturnValue(
        mockSelectQuery(makeUser())
      );

      PasswordReset.findOneAndUpdate.mockResolvedValueOnce(
        reservation
      );

      PasswordReset.updateOne.mockRejectedValue(
        new Error("Database unavailable")
      );

      const consoleError = vi
        .spyOn(console, "error")
        .mockImplementation(() => {});

      try {
        const response = await post(
          "/api/v1/auth/forgot-password"
        ).send({
          mobile: MOBILE,
        });

        expect(response.status).toBe(200);
        expect(response.body.success).toBe(true);

        expect(sendPasswordResetCode).toHaveBeenCalledTimes(1);
        expect(PasswordReset.updateOne).toHaveBeenCalledTimes(3);

        expect(consoleError).toHaveBeenCalledWith(
          "CRITICAL: Password reset email was delivered, but its OTP could not be activated. Customer may need to request another OTP."
        );
      } finally {
        consoleError.mockRestore();
      }
    });

    it("should not activate a reservation replaced by a newer request", async () => {
      const reservation = {
        _id: "507f1f77bcf86cd799439099",
      };

      User.findOne.mockReturnValue(
        mockSelectQuery(makeUser())
      );

      PasswordReset.findOneAndUpdate.mockResolvedValueOnce(
        reservation
      );

      PasswordReset.updateOne.mockResolvedValueOnce({
        matchedCount: 0,
        modifiedCount: 0,
      });

      PasswordReset.findOne.mockReturnValue(
        mockSelectQuery(null)
      );

      const consoleError = vi
        .spyOn(console, "error")
        .mockImplementation(() => {});

      try {
        const response = await post(
          "/api/v1/auth/forgot-password"
        ).send({
          mobile: MOBILE,
        });

        expect(response.status).toBe(200);
        expect(response.body.success).toBe(true);

        expect(PasswordReset.updateOne).toHaveBeenCalledTimes(1);

        const activationFilter =
          PasswordReset.updateOne.mock.calls[0][0];

        expect(activationFilter).toEqual(
          expect.objectContaining({
            _id: reservation._id,
            deliveryStatus: "PENDING",
            deliveryAttemptId: expect.any(String),
            codeHash: expect.any(String),
          })
        );

        expect(PasswordReset.findOne).toHaveBeenCalledWith({
          _id: reservation._id,
          codeHash: activationFilter.codeHash,
          deliveryStatus: "ACTIVE",
        });

        expect(consoleError).toHaveBeenCalledWith(
          "CRITICAL: Password reset email was delivered, but its OTP could not be activated. Customer may need to request another OTP."
        );
      } finally {
        consoleError.mockRestore();
      }
    });

    it("should return a generic response for an unknown mobile number", async () => {
      User.findOne.mockReturnValue(mockSelectQuery(null));

      const response = await post(
        "/api/v1/auth/forgot-password"
      ).send({
        mobile: MOBILE,
      });

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(sendPasswordResetCode).not.toHaveBeenCalled();
      expect(PasswordReset.findOneAndUpdate).not.toHaveBeenCalled();
    });

    it("should return a generic response for an invalid mobile number", async () => {
      const response = await post(
        "/api/v1/auth/forgot-password"
      ).send({
        mobile: "12345",
      });

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(User.findOne).not.toHaveBeenCalled();
      expect(sendPasswordResetCode).not.toHaveBeenCalled();
    });

    it("should enforce the 60-second resend cooldown", async () => {
      const user = makeUser();

      User.findOne.mockReturnValue(mockSelectQuery(user));

      const duplicateKeyError = new Error("Duplicate key");
      duplicateKeyError.code = 11000;

      PasswordReset.findOneAndUpdate.mockRejectedValueOnce(
        duplicateKeyError
      );

      const response = await post(
        "/api/v1/auth/forgot-password"
      ).send({
        mobile: MOBILE,
      });

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);

      expect(
        PasswordReset.findOneAndUpdate
      ).toHaveBeenCalledTimes(1);

      expect(sendPasswordResetCode).not.toHaveBeenCalled();
      expect(PasswordReset.updateOne).not.toHaveBeenCalled();
    });

    it("should mark the reserved challenge as failed when email delivery fails", async () => {
      const reservation = {
        _id: "507f1f77bcf86cd799439099",
      };

      User.findOne.mockReturnValue(
        mockSelectQuery(makeUser())
      );

      PasswordReset.findOneAndUpdate.mockResolvedValueOnce(
        reservation
      );

      sendPasswordResetCode.mockRejectedValue(
        new Error("Email delivery failed")
      );

      const response = await post(
        "/api/v1/auth/forgot-password"
      ).send({
        mobile: MOBILE,
      });

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);

      expect(
        PasswordReset.findOneAndUpdate
      ).toHaveBeenCalledTimes(1);

      const reservationUpdate =
        PasswordReset.findOneAndUpdate.mock.calls[0][1];

      expect(PasswordReset.updateOne).toHaveBeenCalledWith(
        {
          _id: reservation._id,
          deliveryAttemptId:
            reservationUpdate.$set.deliveryAttemptId,
          deliveryStatus: "PENDING",
        },
        {
          $set: {
            deliveryStatus: "FAILED",
          },
          $unset: {
            deliveryAttemptId: 1,
          },
        }
      );
    });
  });

  describe("Verify Reset OTP", () => {
    it("should reject an incorrect OTP and increment attempts", async () => {
      User.findOne.mockReturnValue(
        mockSelectQuery({ _id: USER_ID })
      );

      PasswordReset.findOne.mockResolvedValue(
        makeChallenge({
          codeHash: hashCode("123456"),
          attempts: 0,
        })
      );

      const response = await post(
        "/api/v1/auth/verify-reset-otp"
      ).send({
        mobile: MOBILE,
        code: "654321",
      });

      expect(response.status).toBe(400);
      expect(response.body.success).toBe(false);

      expect(PasswordReset.updateOne).toHaveBeenCalledWith(
        expect.objectContaining({
          attempts: { $lt: 5 },
        }),
        {
          $inc: {
            attempts: 1,
          },
        }
      );
    });

    it("should reject an OTP after five failed attempts", async () => {
      User.findOne.mockReturnValue(
        mockSelectQuery({ _id: USER_ID })
      );

      PasswordReset.findOne.mockResolvedValue(
        makeChallenge({
          attempts: 5,
        })
      );

      const response = await post(
        "/api/v1/auth/verify-reset-otp"
      ).send({
        mobile: MOBILE,
        code: "123456",
      });

      expect(response.status).toBe(400);
      expect(response.body.success).toBe(false);
      expect(PasswordReset.updateOne).not.toHaveBeenCalled();
      expect(PasswordReset.findOneAndUpdate).not.toHaveBeenCalled();
    });

    it("should reject an expired OTP", async () => {
      User.findOne.mockReturnValue(
        mockSelectQuery({ _id: USER_ID })
      );

      PasswordReset.findOne.mockResolvedValue(
        makeChallenge({
          expiresAt: new Date(Date.now() - 1_000),
        })
      );

      const response = await post(
        "/api/v1/auth/verify-reset-otp"
      ).send({
        mobile: MOBILE,
        code: "123456",
      });

      expect(response.status).toBe(400);
      expect(response.body.success).toBe(false);
      expect(PasswordReset.findOneAndUpdate).not.toHaveBeenCalled();
    });

    it("should verify a valid OTP and issue a reset token", async () => {
      User.findOne.mockReturnValue(
        mockSelectQuery({ _id: USER_ID })
      );

      PasswordReset.findOne.mockResolvedValue(
        makeChallenge({
          codeHash: hashCode("123456"),
        })
      );

      PasswordReset.findOneAndUpdate.mockResolvedValue({
        _id: "507f1f77bcf86cd799439099",
      });

      const response = await post(
        "/api/v1/auth/verify-reset-otp"
      ).send({
        mobile: MOBILE,
        code: "123456",
      });

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.resetToken).toMatch(/^[a-f0-9]{64}$/);
      expect(response.body.expiresIn).toBe(600);

      const update =
        PasswordReset.findOneAndUpdate.mock.calls[0][1];

      expect(update.$set.resetTokenHash).toBe(
        hashToken(response.body.resetToken)
      );
    });

    it("should reject reuse of an OTP after a reset token was issued", async () => {
      User.findOne.mockReturnValue(
        mockSelectQuery({ _id: USER_ID })
      );

      PasswordReset.findOne.mockResolvedValue(
        makeChallenge({
          resetTokenHash: hashToken("a".repeat(64)),
          resetTokenExpiresAt: new Date(Date.now() + 600_000),
        })
      );

      const response = await post(
        "/api/v1/auth/verify-reset-otp"
      ).send({
        mobile: MOBILE,
        code: "123456",
      });

      expect(response.status).toBe(400);
      expect(response.body.success).toBe(false);
      expect(PasswordReset.findOneAndUpdate).not.toHaveBeenCalled();
    });
  });

  describe("Reset Password", () => {
    it("should reject passwords shorter than eight characters", async () => {
      const response = await post(
        "/api/v1/auth/reset-password"
      ).send({
        mobile: MOBILE,
        resetToken: "a".repeat(64),
        password: "short",
        confirmPassword: "short",
      });

      expect(response.status).toBe(400);
      expect(response.body.success).toBe(false);
      expect(mongoose.startSession).not.toHaveBeenCalled();
    });

    it("should reject mismatched passwords", async () => {
      const response = await post(
        "/api/v1/auth/reset-password"
      ).send({
        mobile: MOBILE,
        resetToken: "a".repeat(64),
        password: NEW_PASSWORD,
        confirmPassword: "DifferentPassword123",
      });

      expect(response.status).toBe(400);
      expect(response.body.success).toBe(false);
      expect(mongoose.startSession).not.toHaveBeenCalled();
    });

    it("should reject an invalid reset token", async () => {
      const response = await post(
        "/api/v1/auth/reset-password"
      ).send({
        mobile: MOBILE,
        resetToken: "invalid-token",
        password: NEW_PASSWORD,
        confirmPassword: NEW_PASSWORD,
      });

      expect(response.status).toBe(400);
      expect(response.body.success).toBe(false);
      expect(mongoose.startSession).not.toHaveBeenCalled();
    });

    it("should successfully change the password and increment tokenVersion", async () => {
      const resetToken = "b".repeat(64);

      const user = makeUser({
        tokenVersion: 2,
      });

      const challenge = makeChallenge({
        resetTokenHash: hashToken(resetToken),
        resetTokenExpiresAt: new Date(Date.now() + 600_000),
      });

      User.findOne.mockReturnValue(
        mockTransactionalUserQuery(user)
      );

      PasswordReset.findOne.mockReturnValue(
        mockSessionQuery(challenge)
      );

      PasswordReset.findOneAndDelete.mockReturnValue(
        mockSessionQuery(challenge)
      );

      const response = await post(
        "/api/v1/auth/reset-password"
      ).send({
        mobile: MOBILE,
        resetToken,
        password: NEW_PASSWORD,
        confirmPassword: NEW_PASSWORD,
      });

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);

      expect(user.password).toBe(NEW_PASSWORD);
      expect(user.tokenVersion).toBe(3);

      expect(user.save).toHaveBeenCalledWith({
        session: mockSession,
      });

      expect(PasswordReset.findOneAndDelete).toHaveBeenCalledWith(
        expect.objectContaining({
          _id: challenge._id,
          user: USER_ID,
          resetTokenHash: hashToken(resetToken),
          resetTokenExpiresAt: expect.objectContaining({
            $gt: expect.any(Date),
          }),
        })
      );

      expect(mockSession.withTransaction).toHaveBeenCalledTimes(1);
      expect(mockSession.endSession).toHaveBeenCalledTimes(1);
    });

    it("should reject an expired reset token", async () => {
      const resetToken = "c".repeat(64);
      const user = makeUser();

      User.findOne.mockReturnValue(
        mockTransactionalUserQuery(user)
      );

      PasswordReset.findOne.mockReturnValue(
        mockSessionQuery(
          makeChallenge({
            resetTokenHash: hashToken(resetToken),
            resetTokenExpiresAt: new Date(Date.now() - 1_000),
          })
        )
      );

      const response = await post(
        "/api/v1/auth/reset-password"
      ).send({
        mobile: MOBILE,
        resetToken,
        password: NEW_PASSWORD,
        confirmPassword: NEW_PASSWORD,
      });

      expect(response.status).toBe(400);
      expect(response.body.success).toBe(false);
      expect(PasswordReset.findOneAndDelete).not.toHaveBeenCalled();
      expect(user.save).not.toHaveBeenCalled();
      expect(mockSession.endSession).toHaveBeenCalled();
    });

    it("should not consume the token if saving the password fails", async () => {
      const resetToken = "d".repeat(64);

      const user = makeUser({
        save: vi.fn().mockRejectedValue(
          new Error("Database write failed")
        ),
      });

      const challenge = makeChallenge({
        resetTokenHash: hashToken(resetToken),
        resetTokenExpiresAt: new Date(Date.now() + 600_000),
      });

      User.findOne.mockReturnValue(
        mockTransactionalUserQuery(user)
      );

      PasswordReset.findOne.mockReturnValue(
        mockSessionQuery(challenge)
      );

      PasswordReset.findOneAndDelete.mockReturnValue(
        mockSessionQuery(challenge)
      );

      const response = await post(
        "/api/v1/auth/reset-password"
      ).send({
        mobile: MOBILE,
        resetToken,
        password: NEW_PASSWORD,
        confirmPassword: NEW_PASSWORD,
      });

      expect(response.status).toBe(500);
      expect(response.body.success).toBe(false);
      expect(mockSession.withTransaction).toHaveBeenCalled();
      expect(mockSession.endSession).toHaveBeenCalled();
    });
  });
});
