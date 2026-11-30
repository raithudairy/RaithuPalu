import nodemailer from "nodemailer";
import User from "../models/User.js";

let transporter;

const getTransporter = () => {
  if (transporter) return transporter;

  const host = process.env.SMTP_HOST;
  const port = Number(process.env.SMTP_PORT || 587);
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;

  if (!host || !user || !pass || !Number.isInteger(port) || port <= 0) {
    return null;
  }

  const secure = process.env.SMTP_SECURE === "true" || port === 465;

  transporter = nodemailer.createTransport({
    host,
    port,
    secure,
    auth: { user, pass },
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000,
  });

  return transporter;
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

  const mailer = getTransporter();
  const from = process.env.EMAIL_FROM;

  if (!mailer || !from) {
    return { skipped: true, reason: "SMTP is not configured." };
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

    const info = await mailer.sendMail({
      from,
      to: user.email,
      subject: `Raithu Palu: ${title}`,
      text: `Hello ${user.fullName || "Customer"},\n\n${message}\n\nRaithu Palu`,
      html: `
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

    return { sent: true, messageId: info.messageId };
  } catch (error) {
    // Email is best-effort. Never throw into milk, billing, or payment operations.
    console.error("Notification email failed:", error.message);
    return { sent: false };
  }
};


export const sendEmailVerificationCode = async (email, code) => {
  const mailer = getTransporter();
  const from = process.env.EMAIL_FROM;
  if (!mailer || !from) throw new Error("SMTP is not configured.");

  const safeCode = escapeHtml(code);
  await mailer.sendMail({
    from,
    to: email,
    subject: "Verify your Raithu Palu email address",
    text: `Your Raithu Palu verification code is ${code}. It expires in 5 minutes. Do not share this code.`,
    html: `<div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;padding:24px;color:#203c27"><h2>Raithu Palu email verification</h2><p>Enter this six-digit code to verify your email address:</p><p style="font-size:30px;font-weight:700;letter-spacing:8px">${safeCode}</p><p>This code expires in 5 minutes. Do not share it with anyone.</p><p style="font-size:12px;color:#718078">If you did not request this code, ignore this email.</p></div>`,
  });
};
