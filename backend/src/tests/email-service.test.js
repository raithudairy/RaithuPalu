import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../models/User.js", () => ({
  default: {
    findOne: vi.fn(),
  },
}));

import User from "../models/User.js";
import {
  sendEmailVerificationCode,
  sendNotificationEmail,
  sendBillEmail,
  sendPaymentReceiptEmail,
} from "../services/emailService.js";

const BREVO_EMAIL_URL = "https://api.brevo.com/v3/smtp/email";
const API_KEY = "test-brevo-api-key";
const SENDER = '"Raithu Palu" <sender@example.test>';

const response = (body = { messageId: "brevo-message-id" }) => ({
  ok: true,
  status: 201,
  json: vi.fn().mockResolvedValue(body),
});

const mockCustomer = (customer) => {
  const lean = vi.fn().mockResolvedValue(customer);
  const select = vi.fn().mockReturnValue({ lean });
  User.findOne.mockReturnValue({ select });
  return { select, lean };
};

const getFetchRequest = () => {
  const [url, options] = globalThis.fetch.mock.calls[0];
  return { url, options, payload: JSON.parse(options.body) };
};

describe("emailService Brevo delivery", () => {
  beforeEach(() => {
    vi.stubEnv("BREVO_API_KEY", API_KEY);
    vi.stubEnv("EMAIL_FROM", SENDER);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response()));
    User.findOne.mockReset();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("sends a verification email with the Brevo sender, headers, and unchanged content", async () => {
    await sendEmailVerificationCode("customer@example.test", "123456");

    const { url, options, payload } = getFetchRequest();
    expect(url).toBe(BREVO_EMAIL_URL);
    expect(options.method).toBe("POST");
    expect(options.headers).toEqual({
      accept: "application/json",
      "api-key": API_KEY,
      "content-type": "application/json",
    });
    expect(payload).toEqual({
      sender: { name: "Raithu Palu", email: "sender@example.test" },
      to: [{ email: "customer@example.test" }],
      subject: "Verify your Raithu Palu email address",
      textContent:
        "Your Raithu Palu verification code is 123456. It expires in 5 minutes. Do not share this code.",
      htmlContent:
        '<div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;padding:24px;color:#203c27"><h2>Raithu Palu email verification</h2><p>Enter this six-digit code to verify your email address:</p><p style="font-size:30px;font-weight:700;letter-spacing:8px">123456</p><p>This code expires in 5 minutes. Do not share it with anyone.</p><p style="font-size:12px;color:#718078">If you did not request this code, ignore this email.</p></div>',
    });
  });

  it("sends allowed customer notifications using the existing recipient query and content", async () => {
    const { select } = mockCustomer({
      fullName: "A <B>",
      email: "customer@example.test",
      emailVerified: true,
    });

    const result = await sendNotificationEmail("customer-id", {
      type: "PAYMENT_RECORDED",
      title: "Payment <recorded>",
      message: "Paid & updated\nThank you",
    });

    expect(User.findOne).toHaveBeenCalledWith({
      _id: "customer-id",
      role: "CUSTOMER",
      status: "ACTIVE",
      emailVerified: true,
    });
    expect(select).toHaveBeenCalledWith("fullName email emailVerified");
    expect(result).toEqual({ sent: true, messageId: "brevo-message-id" });

    const { url, options, payload } = getFetchRequest();
    expect(url).toBe(BREVO_EMAIL_URL);
    expect(options.headers["api-key"]).toBe(API_KEY);
    expect(payload).toEqual({
      sender: { name: "Raithu Palu", email: "sender@example.test" },
      to: [{ email: "customer@example.test" }],
      subject: "Raithu Palu: Payment <recorded>",
      textContent: "Hello A <B>,\n\nPaid & updated\nThank you\n\nRaithu Palu",
      htmlContent: `
        <div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;padding:24px;color:#203c27">
          <h2 style="margin:0 0 20px">Raithu Palu</h2>
          <p>Hello A &lt;B&gt;,</p>
          <h3>Payment &lt;recorded&gt;</h3>
          <p style="line-height:1.6">Paid &amp; updated<br>Thank you</p>
          <hr style="border:0;border-top:1px solid #e5ebe5;margin:24px 0">
          <p style="font-size:12px;color:#718078">This is an automated message from Raithu Palu.</p>
        </div>
      `,
    });
  });

  it.each(["BREVO_API_KEY", "EMAIL_FROM"])(
    "throws for verification when %s is missing",
    async (missingVariable) => {
      vi.stubEnv(missingVariable, "");

      await expect(
        sendEmailVerificationCode("customer@example.test", "123456"),
      ).rejects.toThrow("Brevo email service is not configured.");
      expect(globalThis.fetch).not.toHaveBeenCalled();
    },
  );

  it.each(["BREVO_API_KEY", "EMAIL_FROM"])(
    "skips notification delivery when %s is missing",
    async (missingVariable) => {
      vi.stubEnv(missingVariable, "");

      await expect(
        sendNotificationEmail("customer-id", {
          type: "PAYMENT_RECORDED",
          title: "Payment received",
          message: "Payment received",
        }),
      ).resolves.toEqual({ skipped: true, reason: "Brevo email service is not configured." });
      expect(User.findOne).not.toHaveBeenCalled();
      expect(globalThis.fetch).not.toHaveBeenCalled();
    },
  );

  it("throws on provider HTTP errors for verification without exposing response content", async () => {
    globalThis.fetch.mockResolvedValue({
      ok: false,
      status: 429,
      json: vi.fn().mockResolvedValue({ message: "private provider detail" }),
    });

    await expect(
      sendEmailVerificationCode("customer@example.test", "123456"),
    ).rejects.toThrow("Brevo email request failed with status 429.");
  });

  it("logs and swallows provider HTTP errors for notifications", async () => {
    mockCustomer({
      fullName: "Customer",
      email: "customer@example.test",
      emailVerified: true,
    });
    globalThis.fetch.mockResolvedValue({
      ok: false,
      status: 503,
      json: vi.fn().mockResolvedValue({ message: "private provider detail" }),
    });
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});

    await expect(
      sendNotificationEmail("customer-id", {
        type: "PAYMENT_RECORDED",
        title: "Payment received",
        message: "Sensitive notification content",
      }),
    ).resolves.toEqual({ sent: false });

    expect(consoleError).toHaveBeenCalledWith(
      "Notification email failed:",
      "Brevo email request failed with status 503.",
    );
    expect(JSON.stringify(consoleError.mock.calls)).not.toContain(API_KEY);
    expect(JSON.stringify(consoleError.mock.calls)).not.toContain("Sensitive notification content");
  });

  it("propagates verification network errors", async () => {
    globalThis.fetch.mockRejectedValue(new Error("network unavailable"));

    await expect(
      sendEmailVerificationCode("customer@example.test", "123456"),
    ).rejects.toThrow("network unavailable");
  });

  it("logs and swallows notification network errors", async () => {
    mockCustomer({
      fullName: "Customer",
      email: "customer@example.test",
      emailVerified: true,
    });
    globalThis.fetch.mockRejectedValue(new Error("network unavailable"));
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});

    await expect(
      sendNotificationEmail("customer-id", {
        type: "PAYMENT_RECORDED",
        title: "Payment received",
        message: "Sensitive notification content",
      }),
    ).resolves.toEqual({ sent: false });

    expect(consoleError).toHaveBeenCalledWith(
      "Notification email failed:",
      "network unavailable",
    );
    expect(JSON.stringify(consoleError.mock.calls)).not.toContain(API_KEY);
    expect(JSON.stringify(consoleError.mock.calls)).not.toContain("Sensitive notification content");
  });

  it("does not look up customers for notification types outside the email allowlist", async () => {
    await expect(
      sendNotificationEmail("customer-id", {
        type: "MILK_DELIVERED",
        title: "Milk delivered",
        message: "Milk delivered",
      }),
    ).resolves.toEqual({ skipped: true });

    expect(User.findOne).not.toHaveBeenCalled();
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });

  it("does not send to a customer whose email is not verified", async () => {
    mockCustomer({
      fullName: "Customer",
      email: "customer@example.test",
      emailVerified: false,
    });

    await expect(
      sendNotificationEmail("customer-id", {
        type: "PAYMENT_RECORDED",
        title: "Payment received",
        message: "Payment received",
      }),
    ).resolves.toEqual({
      skipped: true,
      reason: "Customer email is not verified.",
    });
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });

  it("sends a bill email with the correct customer and PDF attachment", async () => {
    mockCustomer({
      fullName: "Test Customer",
      email: "customer@example.test",
      emailVerified: true,
    });

    const pdfBuffer = Buffer.from("%PDF-test-bill");

    const result = await sendBillEmail({
      userId: "customer-id",
      bill: {
        customer: "customer-id",
        billingMonth: 12,
        billingYear: 2026,
      },
      pdfBuffer,
      pdfFilename: "bill-12-2026.pdf",
      billUrl: "https://example.test/customer/bills",
    });

    expect(result).toEqual({
      sent: true,
      messageId: "brevo-message-id",
    });

    expect(User.findOne).toHaveBeenCalledWith({
      _id: "customer-id",
      role: "CUSTOMER",
      status: "ACTIVE",
      emailVerified: true,
    });

    const { payload } = getFetchRequest();

    expect(payload.to).toEqual([
      { email: "customer@example.test" },
    ]);

    expect(payload.attachment).toEqual([
      {
        name: "bill-12-2026.pdf",
        content: pdfBuffer.toString("base64"),
      },
    ]);

    expect(payload.subject).toContain("12/2026");
    expect(payload.htmlContent).toContain(
      "https://example.test/customer/bills"
    );
  });

  it("sends a payment receipt email with the correct customer and PDF attachment", async () => {
    mockCustomer({
      fullName: "Test Customer",
      email: "customer@example.test",
      emailVerified: true,
    });

    const pdfBuffer = Buffer.from("%PDF-test-receipt");

    const result = await sendPaymentReceiptEmail({
      userId: "customer-id",
      payment: {
        customer: "customer-id",
        amountReceived: 500,
      },
      pdfBuffer,
      pdfFilename: "receipt-001.pdf",
      receiptUrl: "https://example.test/customer/payments",
    });

    expect(result).toEqual({
      sent: true,
      messageId: "brevo-message-id",
    });

    expect(User.findOne).toHaveBeenCalledWith({
      _id: "customer-id",
      role: "CUSTOMER",
      status: "ACTIVE",
      emailVerified: true,
    });

    const { payload } = getFetchRequest();

    expect(payload.to).toEqual([
      { email: "customer@example.test" },
    ]);

    expect(payload.attachment).toEqual([
      {
        name: "receipt-001.pdf",
        content: pdfBuffer.toString("base64"),
      },
    ]);

    expect(payload.textContent).toContain("Rs. 500.00");
    expect(payload.htmlContent).toContain(
      "https://example.test/customer/payments"
    );
  });

  it("does not send a bill PDF when customer ownership does not match", async () => {
    const result = await sendBillEmail({
      userId: "customer-id",
      bill: {
        customer: "another-customer-id",
        billingMonth: 12,
        billingYear: 2026,
      },
      pdfBuffer: Buffer.from("%PDF-test"),
      pdfFilename: "bill.pdf",
      billUrl: "https://example.test/customer/bills",
    });

    expect(result).toEqual({
      skipped: true,
      reason: "Bill does not belong to the recipient customer.",
    });

    expect(User.findOne).not.toHaveBeenCalled();
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });

  it("does not send a payment receipt when customer ownership does not match", async () => {
    const result = await sendPaymentReceiptEmail({
      userId: "customer-id",
      payment: {
        customer: "another-customer-id",
        amountReceived: 500,
      },
      pdfBuffer: Buffer.from("%PDF-test"),
      pdfFilename: "receipt.pdf",
      receiptUrl: "https://example.test/customer/payments",
    });

    expect(result).toEqual({
      skipped: true,
      reason: "Payment does not belong to the recipient customer.",
    });

    expect(User.findOne).not.toHaveBeenCalled();
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });

  it.each([
    ["bill", sendBillEmail],
    ["payment receipt", sendPaymentReceiptEmail],
  ])(
    "does not send a %s email when the customer is inactive or unverified",
    async (type, sendEmail) => {
      mockCustomer(null);

      const document =
        type === "bill"
          ? {
              customer: "customer-id",
              billingMonth: 12,
              billingYear: 2026,
            }
          : {
              customer: "customer-id",
              amountReceived: 500,
            };

      const result =
        type === "bill"
          ? await sendEmail({
              userId: "customer-id",
              bill: document,
              pdfBuffer: Buffer.from("%PDF-test"),
              pdfFilename: "bill.pdf",
              billUrl: "https://example.test/customer/bills",
            })
          : await sendEmail({
              userId: "customer-id",
              payment: document,
              pdfBuffer: Buffer.from("%PDF-test"),
              pdfFilename: "receipt.pdf",
              receiptUrl: "https://example.test/customer/payments",
            });

      expect(result).toEqual({
        skipped: true,
        reason: "Customer email is not verified.",
      });

      expect(User.findOne).toHaveBeenCalledWith({
        _id: "customer-id",
        role: "CUSTOMER",
        status: "ACTIVE",
        emailVerified: true,
      });

      expect(globalThis.fetch).not.toHaveBeenCalled();
    }
  );

});
