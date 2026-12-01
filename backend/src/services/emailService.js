import User from "../models/User.js";

const BREVO_EMAIL_URL = "https://api.brevo.com/v3/smtp/email";

const parseSender = (configuredFrom) => {
  const value = configuredFrom.trim();
  const match = /^(?:"([^"]+)"|([^<>]+))\s*<([^<>]+)>$/.exec(value);

  if (match) {
    const name = (match[1] || match[2]).trim();
    const email = match[3].trim();
    if (!name || !email) {
      throw new Error("EMAIL_FROM must contain a sender name and email address.");
    }
    return { name, email };
  }

  if (!value || value.includes("<") || value.includes(">") || /\s/.test(value)) {
    throw new Error("EMAIL_FROM must be an email address or a sender name and email address.");
  }

  return { email: value };
};

const sendBrevoEmail = async (email) => {
  const apiKey = process.env.BREVO_API_KEY;
  const configuredFrom = process.env.EMAIL_FROM;
  if (!apiKey || !configuredFrom) {
    throw new Error("SMTP is not configured.");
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

  if (!response.ok) {
    throw new Error(`Brevo email request failed with status ${response.status}.`);
  }

  return response.json();
};

const escapeHtml = (value = "") =>
  String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character]);

const EMAIL_NOTIFICATION_TYPES = new Set([
  "BILL_GENERATED",
  "BILL_UPDATED",
  "PAYMENT_RECORDED",
  "PAYMENT_REVERSED",
  "CREDIT_APPLIED",
]);

export const sendNotificationEmail = async (userId, notification) => {
  if (!userId || !notification || !EMAIL_NOTIFICATION_TYPES.has(notification.type)) {
    return { skipped: true };
  }

  if (!process.env.BREVO_API_KEY || !process.env.EMAIL_FROM) {
    return { skipped: true, reason: "Brevo email service is not configured." };
  }

  try {
    const user = await User.findOne({
      _id: userId,
      role: "CUSTOMER",
      status: "ACTIVE",
      emailVerified: true,
    }).select("fullName email emailVerified").lean();

    if (!user?.email || user.emailVerified !== true) {
      return { skipped: true, reason: "Customer email is not verified." };
    }

    const title = String(notification.title || "Raithu Palu update");
    const message = String(notification.message || "");
    const safeName = escapeHtml(user.fullName || "Customer");
    const safeTitle = escapeHtml(title);
    const safeMessage = escapeHtml(message).replace(/\n/g, "<br>");

    const result = await sendBrevoEmail({
      to: [{ email: user.email }],
      subject: `Raithu Palu: ${title}`,
      textContent: `Hello ${user.fullName || "Customer"},\n\n${message}\n\nRaithu Palu`,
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
    // Email is best-effort. Never throw into milk, billing, or payment operations.
    console.error("Notification email failed:", error.message);
    return { sent: false };
  }
};


export const sendEmailVerificationCode = async (email, code) => {
  if (!process.env.BREVO_API_KEY || !process.env.EMAIL_FROM) {
    throw new Error("Brevo email service is not configured.");
  }

  const safeCode = escapeHtml(code);
  await sendBrevoEmail({
    to: [{ email }],
    subject: "Verify your Raithu Palu email address",
    textContent: `Your Raithu Palu verification code is ${code}. It expires in 5 minutes. Do not share this code.`,
    htmlContent: `<div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;padding:24px;color:#203c27"><h2>Raithu Palu email verification</h2><p>Enter this six-digit code to verify your email address:</p><p style="font-size:30px;font-weight:700;letter-spacing:8px">${safeCode}</p><p>This code expires in 5 minutes. Do not share it with anyone.</p><p style="font-size:12px;color:#718078">If you did not request this code, ignore this email.</p></div>`,
  });
};
