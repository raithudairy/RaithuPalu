
import User from "../models/User.js";

const BREVO_EMAIL_URL = "https://api.brevo.com/v3/smtp/email";

const parseSender = (configuredFrom) => {
  const value = configuredFrom.trim();
  const match = /^(?:"([^"]+)"|([^<>]+))\s*<([^<>]+)>$/.exec(value);

  if (match) {
    const name = (match[1] || match[2]).trim();
    const email = match[3].trim();

    if (!name || !email) {
      throw new Error(
        "EMAIL_FROM must contain a sender name and email address."
      );
    }

    return { name, email };
  }

  if (
    !value ||
    value.includes("<") ||
    value.includes(">") ||
    /\s/.test(value)
  ) {
    throw new Error(
      "EMAIL_FROM must be an email address or a sender name and email address."
    );
  }

  return { email: value };
};

const sendBrevoEmail = async (email) => {
  const apiKey = process.env.BREVO_API_KEY;
  const configuredFrom = process.env.EMAIL_FROM;

  if (!apiKey || !configuredFrom) {
    throw new Error("Brevo email service is not configured.");
  }

  const response = await fetch(BREVO_EMAIL_URL, {
    method: "POST",
    headers: {
      accept: "application/json",
      "api-key": apiKey,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      sender: parseSender(configuredFrom),
      ...email,
    }),
    signal: AbortSignal.timeout(15000),
  });

  let responseData = {};

  try {
    if (typeof response.json === "function") {
      responseData = await response.json();
    }
  } catch {
    responseData = {};
  }

  if (!response.ok) {
    throw new Error(
      `Brevo email request failed with status ${response.status}.`
    );
  }

  return responseData;
};

const escapeHtml = (value = "") =>
  String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character]);

const normalizePdfAttachment = (attachment) => {
  if (!attachment?.buffer || !attachment?.filename) {
    throw new Error("A PDF buffer and filename are required.");
  }

  const buffer = Buffer.isBuffer(attachment.buffer)
    ? attachment.buffer
    : Buffer.from(attachment.buffer);

  if (!buffer.length) {
    throw new Error("PDF attachment is empty.");
  }

  return {
    name: String(attachment.filename).replace(
      /[^a-zA-Z0-9._-]/g,
      "_"
    ),
    content: buffer.toString("base64"),
  };
};

// Supports both populated customer documents and raw customer ObjectIds.
const getDocumentCustomerId = (document) => {
  const customer = document?.customer;
  const customerId = customer?._id || customer;

  return customerId ? String(customerId) : null;
};

const EMAIL_NOTIFICATION_TYPES = new Set([
  "BILL_GENERATED",
  "BILL_UPDATED",
  "PAYMENT_RECORDED",
  "PAYMENT_REVERSED",
  "CREDIT_APPLIED",
]);

export const sendNotificationEmail = async (userId, notification) => {
  if (
    !userId ||
    !notification ||
    !EMAIL_NOTIFICATION_TYPES.has(notification.type)
  ) {
    return { skipped: true };
  }

  if (!process.env.BREVO_API_KEY || !process.env.EMAIL_FROM) {
    return {
      skipped: true,
      reason: "Brevo email service is not configured.",
    };
  }

  try {
    const user = await User.findOne({
      _id: userId,
      role: "CUSTOMER",
      status: "ACTIVE",
      emailVerified: true,
    })
      .select("fullName email emailVerified")
      .lean();

    if (!user?.email || user.emailVerified !== true) {
      return {
        skipped: true,
        reason: "Customer email is not verified.",
      };
    }

    const title = String(notification.title || "Raithu Palu update");
    const message = String(notification.message || "");
    const safeName = escapeHtml(user.fullName || "Customer");
    const safeTitle = escapeHtml(title);
    const safeMessage = escapeHtml(message).replace(/\n/g, "<br>");

    const result = await sendBrevoEmail({
      to: [{ email: user.email }],
      subject: `Raithu Palu: ${title}`,
      textContent:
        `Hello ${user.fullName || "Customer"},\n\n` +
        `${message}\n\nRaithu Palu`,
      htmlContent: `
        <div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;padding:24px;color:#203c27">
          <h2 style="margin:0 0 20px">Raithu Palu</h2>
          <p>Hello ${safeName},</p>
          <h3>${safeTitle}</h3>
          <p style="line-height:1.6">${safeMessage}</p>
          <hr style="border:0;border-top:1px solid #e5ebe5;margin:24px 0">
          <p style="font-size:12px;color:#718078">This is an automated message from Raithu Palu.</p>
        </div>
      `,
    });

    return { sent: true, messageId: result.messageId };
  } catch (error) {
    console.error("Notification email failed:", error.message);
    return { sent: false };
  }
};

export const sendEmailVerificationCode = async (email, code) => {
  const normalizedEmail = email.trim().toLowerCase();

  await sendBrevoEmail({
    to: [{ email: normalizedEmail }],
    subject: "Verify your Raithu Palu email address",
    textContent: `Your Raithu Palu verification code is ${code}. It expires in 5 minutes. Do not share this code.`,
    htmlContent: `<div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;padding:24px;color:#203c27"><h2>Raithu Palu email verification</h2><p>Enter this six-digit code to verify your email address:</p><p style="font-size:30px;font-weight:700;letter-spacing:8px">${escapeHtml(code)}</p><p>This code expires in 5 minutes. Do not share it with anyone.</p><p style="font-size:12px;color:#718078">If you did not request this code, ignore this email.</p></div>`,
  });
};

export const sendBillEmail = async ({
  userId,
  bill,
  pdfBuffer,
  pdfFilename,
  billUrl,
}) => {
  try {
    if (!userId || !bill || !pdfBuffer || !pdfFilename || !billUrl) {
      throw new Error("Bill email details are incomplete.");
    }

    // Never send a bill PDF to a customer who does not own that bill.
    if (getDocumentCustomerId(bill) !== String(userId)) {
      console.error("Bill email skipped: customer ownership mismatch.");
      return {
        skipped: true,
        reason: "Bill does not belong to the recipient customer.",
      };
    }

    const user = await User.findOne({
      _id: userId,
      role: "CUSTOMER",
      status: "ACTIVE",
      emailVerified: true,
    })
      .select("fullName email emailVerified")
      .lean();

    if (!user?.email || user.emailVerified !== true) {
      return {
        skipped: true,
        reason: "Customer email is not verified.",
      };
    }

    const safeName = escapeHtml(user.fullName || "Customer");
    const safeUrl = escapeHtml(billUrl);

    const billingPeriod = escapeHtml(
      bill.billingMonth && bill.billingYear
        ? `${bill.billingMonth}/${bill.billingYear}`
        : "your billing period"
    );

    const attachment = normalizePdfAttachment({
      buffer: pdfBuffer,
      filename: pdfFilename,
    });

    const result = await sendBrevoEmail({
      to: [{ email: user.email }],
      subject: `Your Raithu Palu milk bill - ${billingPeriod}`,
      textContent:
        `Hello ${user.fullName || "Customer"},\n\n` +
        `Your milk bill for ${billingPeriod} is ready.\n` +
        "Please find the detailed bill PDF attached.\n\n" +
        `View your bill: ${billUrl}\n\nRaithu Palu`,
      htmlContent: `
        <div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;padding:24px;color:#203c27">
          <h2>Raithu Palu</h2>
          <p>Hello ${safeName},</p>
          <p>Your milk bill for <strong>${billingPeriod}</strong> is ready.</p>
          <p>The attached PDF contains your detailed milk consumption history and bill summary.</p>
          <p><a href="${safeUrl}" style="display:inline-block;padding:12px 20px;background:#08a5d8;color:#ffffff;text-decoration:none;border-radius:6px">View your bill</a></p>
          <p style="font-size:12px;color:#718078">Your bill PDF is attached to this email.</p>
        </div>
      `,
      attachment: [attachment],
    });

    return { sent: true, messageId: result.messageId };
  } catch (error) {
    console.error("Bill email failed:", error.message);
    return { sent: false };
  }
};

export const sendPaymentReceiptEmail = async ({
  userId,
  payment,
  pdfBuffer,
  pdfFilename,
  receiptUrl,
}) => {
  try {
    if (
      !userId ||
      !payment ||
      !pdfBuffer ||
      !pdfFilename ||
      !receiptUrl
    ) {
      throw new Error("Payment receipt email details are incomplete.");
    }

    // Never send a payment receipt to a customer who does not own it.
    if (getDocumentCustomerId(payment) !== String(userId)) {
      console.error(
        "Payment receipt email skipped: customer ownership mismatch."
      );
      return {
        skipped: true,
        reason: "Payment does not belong to the recipient customer.",
      };
    }

    const user = await User.findOne({
      _id: userId,
      role: "CUSTOMER",
      status: "ACTIVE",
      emailVerified: true,
    })
      .select("fullName email emailVerified")
      .lean();

    if (!user?.email || user.emailVerified !== true) {
      return {
        skipped: true,
        reason: "Customer email is not verified.",
      };
    }

    const safeName = escapeHtml(user.fullName || "Customer");
    const safeUrl = escapeHtml(receiptUrl);
    const amount = Number(payment.amountReceived || 0).toFixed(2);

    const attachment = normalizePdfAttachment({
      buffer: pdfBuffer,
      filename: pdfFilename,
    });

    const result = await sendBrevoEmail({
      to: [{ email: user.email }],
      subject: "Your Raithu Palu payment receipt",
      textContent:
        `Hello ${user.fullName || "Customer"},\n\n` +
        `We have recorded your payment of Rs. ${amount}.\n` +
        "Please find your payment receipt PDF attached.\n\n" +
        `View your receipt: ${receiptUrl}\n\nRaithu Palu`,
      htmlContent: `
        <div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;padding:24px;color:#203c27">
          <h2>Raithu Palu</h2>
          <p>Hello ${safeName},</p>
          <p>We have recorded your payment of <strong>Rs. ${escapeHtml(amount)}</strong>.</p>
          <p>Your payment receipt is attached as a PDF.</p>
          <p><a href="${safeUrl}" style="display:inline-block;padding:12px 20px;background:#08a5d8;color:#ffffff;text-decoration:none;border-radius:6px">View payment receipt</a></p>
        </div>
      `,
      attachment: [attachment],
    });

    return { sent: true, messageId: result.messageId };
  } catch (error) {
    console.error("Payment receipt email failed:", error.message);
    return { sent: false };
  }
};

export const sendRegistrationConfirmationEmail = async (user) => {
  try {
    if (!user?._id || !user?.mobile || !user?.email) {
      return {
        skipped: true,
        reason: "Registration details are incomplete.",
      };
    }

    const verifiedUser = await User.findOne({
      _id: user._id,
      role: "CUSTOMER",
      status: "ACTIVE",
      emailVerified: true,
    })
      .select("fullName mobile email emailVerified")
      .lean();

    if (!verifiedUser?.email || verifiedUser.emailVerified !== true) {
      return {
        skipped: true,
        reason: "Customer email is not verified.",
      };
    }

    const frontendUrl = (
      process.env.CLIENT_URL || "http://localhost:5173"
    ).replace(/\/+$/, "");

    const safeName = escapeHtml(verifiedUser.fullName || "Customer");
    const safeMobile = escapeHtml(verifiedUser.mobile);
    const safeEmail = escapeHtml(verifiedUser.email);
    const loginUrl = `${frontendUrl}/login`;

    const result = await sendBrevoEmail({
      to: [{ email: verifiedUser.email }],
      subject: "Welcome to Raithu Palu - Registration confirmed",
      textContent:
        `Hello ${verifiedUser.fullName || "Customer"},\n\n` +
        "Your Raithu Palu account registration is confirmed.\n\n" +
        `Registered mobile number: ${verifiedUser.mobile}\n` +
        `Verified email: ${verifiedUser.email}\n\n` +
        `Login: ${loginUrl}\n\nRaithu Palu`,
      htmlContent: `
        <div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;padding:24px;color:#203c27">
          <h2>Welcome to Raithu Palu!</h2>
          <p>Hello ${safeName},</p>
          <p>Your account registration and email verification are complete.</p>
          <p><strong>Registered mobile:</strong> ${safeMobile}</p>
          <p><strong>Verified email:</strong> ${safeEmail}</p>
          <p><a href="${escapeHtml(loginUrl)}" style="display:inline-block;padding:12px 20px;background:#08a5d8;color:white;text-decoration:none;border-radius:6px">Login to Raithu Palu</a></p>
          <p style="font-size:12px;color:#718078">Your password is not included in this email.</p>
        </div>
      `,
    });

    return { sent: true, messageId: result.messageId };
  } catch (error) {
    console.error(
      "Registration confirmation email failed:",
      error.message
    );
    return { sent: false };
  }
};

export const sendPasswordResetCode = async (email, code) => {
  if (
    typeof email !== "string" ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())
  ) {
    throw new Error("A valid recipient email is required.");
  }

  if (typeof code !== "string" || !/^\d{6}$/.test(code)) {
    throw new Error("A valid six-digit reset code is required.");
  }

  const normalizedEmail = email.trim().toLowerCase();
  const safeCode = escapeHtml(code);

  const htmlContent = `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: auto; padding: 24px; color: #171717;">
      <h2>Password reset request</h2>
      <p>We received a request to reset your Raithu Palu account password.</p>
      <p>Your password reset code is:</p>
      <div style="font-size: 30px; font-weight: bold; letter-spacing: 8px; padding: 16px; background: #f3f4f6; text-align: center;">
        ${safeCode}
      </div>
      <p>This code expires in <strong>5 minutes</strong>.</p>
      <p>If you did not request this, you can ignore this email. Your password will not change.</p>
      <p>Raithu Palu Support</p>
    </div>
  `;

  return sendBrevoEmail({
    // Brevo requires an array of recipient objects.
    to: [{ email: normalizedEmail }],
    subject: "Raithu Palu - Password Reset Code",
    textContent:
      `Your Raithu Palu password reset code is ${code}. ` +
      "It expires in 5 minutes. Do not share this code.",
    htmlContent,
  });
};
