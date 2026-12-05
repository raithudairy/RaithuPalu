
import mongoose from "mongoose";
import PDFDocument from "pdfkit";
import { PassThrough } from "node:stream";
import { once } from "node:events";
import Bill from "../models/Bill.js";
import Payment from "../models/Payment.js";

const money = (value) =>
  `Rs. ${Number(value || 0).toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

const date = (value) => {
  if (!value) return "-";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "-";
  return new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  }).format(parsed);
};

const monthName = (month, year) =>
  new Date(Number(year), Number(month) - 1, 1).toLocaleDateString("en-IN", {
    month: "long",
    year: "numeric",
  });

const safeFilePart = (value) =>
  String(value || "document")
    .normalize("NFKD")
    .replace(/[^a-zA-Z0-9-_]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60) || "document";

const createPdfBuffer = async (filename, build) => {
  const doc = new PDFDocument({
    size: "A4",
    margins: { top: 48, bottom: 48, left: 48, right: 48 },
    bufferPages: true,
    info: { Title: filename, Author: "Raithu Palu" },
  });

  const stream = new PassThrough();
  const chunks = [];

  const bufferPromise = (async () => {
    for await (const chunk of stream) {
      chunks.push(Buffer.from(chunk));
    }
    return Buffer.concat(chunks);
  })();

  doc.on("error", (error) => stream.destroy(error));
  doc.pipe(stream);

  try {
    build(doc);
    doc.end();
    const buffer = await bufferPromise;

    return { buffer, filename };
  } catch (error) {
    doc.destroy(error);
    throw error;
  }
};

const sendPdf = async (res, filename, build) => {
  const { buffer } = await createPdfBuffer(filename, build);

  res.setHeader("Content-Type", "application/pdf");
  res.setHeader(
    "Content-Disposition",
    `attachment; filename="${filename}"`
  );
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("Content-Length", buffer.length);

  return res.status(200).send(buffer);
};

const heading = (doc, title, subtitle) => {
  doc.font("Helvetica-Bold").fontSize(20).text("RAITHU PALU");
  doc.moveDown(0.25);
  doc.font("Helvetica-Bold").fontSize(15).text(title);
  doc.font("Helvetica").fontSize(9).fillColor("#555555").text(subtitle);
  doc.fillColor("#111111");
  doc.moveDown(1);
  doc.moveTo(48, doc.y).lineTo(547, doc.y).strokeColor("#999999").stroke();
  doc.moveDown(1);
};

const section = (doc, title) => {
  if (doc.y > 700) doc.addPage();
  doc.moveDown(0.6);
  doc.font("Helvetica-Bold").fontSize(11).text(title);
  doc.moveDown(0.35);
};

const keyValue = (doc, label, value) => {
  const y = doc.y;
  doc.font("Helvetica").fontSize(9).fillColor("#555555").text(label, 48, y, {
    width: 170,
  });
  doc.font("Helvetica-Bold").fontSize(9).fillColor("#111111").text(
    String(value ?? "-"),
    220,
    y,
    { width: 327 }
  );
  doc.moveDown(0.55);
};

const tableHeader = (doc, columns) => {
  if (doc.y > 700) doc.addPage();
  const y = doc.y;
  doc.rect(48, y, 499, 22).fill("#eeeeee");
  doc.fillColor("#222222").font("Helvetica-Bold").fontSize(8);
  for (const column of columns) {
    doc.text(column.label, column.x, y + 7, {
      width: column.width,
      align: column.align || "left",
    });
  }
  doc.y = y + 28;
};

const tableRow = (doc, columns, values) => {
  const rowHeight = 22;
  if (doc.y + rowHeight > 745) doc.addPage();

  const y = doc.y;
  doc.font("Helvetica").fontSize(8).fillColor("#222222");
  columns.forEach((column, index) => {
    doc.text(String(values[index] ?? "-"), column.x, y + 5, {
      width: column.width,
      align: column.align || "left",
      ellipsis: true,
    });
  });

  doc.moveTo(48, y + rowHeight).lineTo(547, y + rowHeight)
    .strokeColor("#dddddd").stroke();
  doc.y = y + rowHeight;
};

const totalLine = (doc, label, value, bold = false) => {
  if (doc.y > 735) doc.addPage();
  doc.font(bold ? "Helvetica-Bold" : "Helvetica").fontSize(9);
  doc.text(label, 300, doc.y, { width: 130, align: "right" });
  doc.text(money(value), 435, doc.y, { width: 112, align: "right" });
  doc.moveDown(0.7);
};

const invalidId = (id) => !mongoose.Types.ObjectId.isValid(id);

const getBillForPdf = async (billId, customerId = null) => {
  const filter = { _id: billId };
  if (customerId) filter.customer = customerId;

  const bill = await Bill.findOne(filter)
    .populate("customer", "fullName mobile")
    .populate("generatedBy", "fullName")
    .populate("adjustments.adjustment", "type amount reason")
    .lean();

  if (!bill) return null;

  const earlierBills = await Bill.find({
    customer: bill.customer?._id || bill.customer,
    periodStart: { $lt: bill.periodStart },
  }).select("balanceDue").lean();

  const openingBalance = Number(
    earlierBills.reduce(
      (sum, item) =>
        sum + Math.round(Number(item.balanceDue || 0) * 100),
      0
    ) / 100
  );

  bill.openingBalance = openingBalance;
  bill.statementTotalDue = Number(
    (openingBalance + Number(bill.periodAmountDue || 0)).toFixed(2)
  );

  return bill;
};

const buildBillPdf = (doc, bill) => {
  const customerName = bill.customer?.fullName || "Customer";

  heading(
    doc,
    "MONTHLY MILK STATEMENT",
    monthName(bill.billingMonth, bill.billingYear)
  );

  section(doc, "CUSTOMER DETAILS");
  keyValue(doc, "Customer name", customerName);
  keyValue(doc, "Mobile number", bill.customer?.mobile || "-");
  keyValue(
    doc,
    "Billing period",
    `${date(bill.periodStart)} to ${date(bill.periodEnd)}`
  );
  keyValue(doc, "Generated on", date(bill.generatedAt));
  keyValue(doc, "Bill status", bill.status || "-");

  section(doc, "MILK ENTRY DETAILS");

  const columns = [
    { label: "Date", x: 48, width: 92 },
    { label: "Session", x: 142, width: 70 },
    { label: "Qty (L)", x: 215, width: 55, align: "right" },
    { label: "Rate/L", x: 275, width: 75, align: "right" },
    { label: "Amount", x: 390, width: 157, align: "right" },
  ];

  tableHeader(doc, columns);

  for (const entry of bill.milkEntries || []) {
    tableRow(doc, columns, [
      date(entry.deliveryDate),
      entry.session,
      Number(entry.quantity || 0).toFixed(2),
      money(entry.pricePerLitre),
      money(entry.amount),
    ]);
  }

  if (!(bill.milkEntries || []).length) {
    tableRow(doc, columns, ["No milk entries", "", "", "", money(0)]);
  }

  section(doc, "BILL SUMMARY");
  totalLine(doc, "Milk charges", bill.milkCharges);
  totalLine(doc, "Adjustments (net)", bill.adjustmentTotal);
  totalLine(doc, "Current period amount", bill.periodAmountDue, true);
  totalLine(doc, "Previous outstanding balance", bill.openingBalance);
  totalLine(doc, "Statement total", bill.statementTotalDue, true);
  totalLine(doc, "Payments allocated to this bill", bill.totalPaid);
  totalLine(doc, "Account credit applied", bill.creditApplied);
  totalLine(doc, "Balance due for this bill", bill.balanceDue, true);

  const adjustmentRows = bill.adjustments || [];

  if (adjustmentRows.length) {
    section(doc, "ADJUSTMENT DETAILS");

    const adjustmentColumns = [
      { label: "Type", x: 48, width: 70 },
      { label: "Description", x: 122, width: 300 },
      { label: "Amount", x: 430, width: 117, align: "right" },
    ];

    tableHeader(doc, adjustmentColumns);

    for (const adjustment of adjustmentRows) {
      tableRow(doc, adjustmentColumns, [
        adjustment.type,
        adjustment.description ||
          adjustment.adjustment?.reason ||
          "Bill adjustment",
        money(adjustment.amount),
      ]);
    }
  }

  doc.moveDown(1.5);
  doc.font("Helvetica").fontSize(8).fillColor("#666666")
    .text("This is a computer-generated statement from Raithu Palu.", {
      align: "center",
    });
};

export const generateBillPdfBuffer = async (billId, customerId = null) => {
  if (invalidId(billId)) {
    throw new Error("Invalid bill ID.");
  }

  const bill = await getBillForPdf(billId, customerId);
  if (!bill) throw new Error("Bill not found.");

  const customerName = bill.customer?.fullName || "Customer";
  const filename =
    `Raithu-Palu-Bill-${safeFilePart(customerName)}-${bill.billingYear}-${String(bill.billingMonth).padStart(2, "0")}.pdf`;

  return createPdfBuffer(filename, (doc) => buildBillPdf(doc, bill));
};

export const downloadBillPdf = async (req, res) => {
  try {
    const customerId =
      req.user.role === "CUSTOMER" ? req.user._id : null;

    const { buffer, filename } = await generateBillPdfBuffer(
      req.params.billId,
      customerId
    );

    res.setHeader("Content-Type", "application/pdf");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="${filename}"`
    );
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("Content-Length", buffer.length);

    return res.status(200).send(buffer);
  } catch (error) {
    if (error.message === "Invalid bill ID.") {
      return res.status(400).json({
        success: false,
        message: error.message,
      });
    }

    if (error.message === "Bill not found.") {
      return res.status(404).json({
        success: false,
        message: error.message,
      });
    }

    console.error("Download bill PDF error:", error);
    return res.status(500).json({
      success: false,
      message: "Unable to generate the bill PDF.",
    });
  }
};

const getPaymentForPdf = async (paymentId, customerId = null) => {
  const filter = { _id: paymentId };
  if (customerId) filter.customer = customerId;

  return Payment.findOne(filter)
    .populate("customer", "fullName mobile")
    .populate("recordedBy", "fullName")
    .populate(
      "allocations.bill",
      "billingMonth billingYear periodStart periodEnd"
    )
    .lean();
};

const buildPaymentReceiptPdf = (doc, payment) => {
  const customerName = payment.customer?.fullName || "Customer";

  heading(doc, "PAYMENT RECEIPT", `Receipt ID: ${payment._id}`);

  section(doc, "PAYMENT DETAILS");
  keyValue(doc, "Customer name", customerName);
  keyValue(doc, "Mobile number", payment.customer?.mobile || "-");
  keyValue(doc, "Payment date", date(payment.paymentDate));
  keyValue(
    doc,
    "Payment method",
    payment.paymentMethod?.replaceAll("_", " ") || "-"
  );
  keyValue(doc, "Receipt reference", payment.receiptReference || "-");
  keyValue(doc, "Payment status", payment.status || "-");
  keyValue(doc, "Recorded by", payment.recordedBy?.fullName || "-");

  section(doc, "PAYMENT ALLOCATION");

  const columns = [
    { label: "Bill period", x: 48, width: 220 },
    { label: "Allocated amount", x: 350, width: 197, align: "right" },
  ];

  tableHeader(doc, columns);

  for (const allocation of payment.allocations || []) {
    const bill = allocation.bill;
    const period = bill
      ? monthName(bill.billingMonth, bill.billingYear)
      : "Bill record";

    tableRow(doc, columns, [period, money(allocation.amount)]);
  }

  if (!(payment.allocations || []).length) {
    tableRow(doc, columns, ["No bill allocation", money(0)]);
  }

  section(doc, "AMOUNT SUMMARY");
  totalLine(doc, "Amount received", payment.amountReceived, true);
  totalLine(doc, "Unallocated amount", payment.unallocatedAmount);

  doc.moveDown(1.5);

  if (payment.status === "REVERSED") {
    doc.font("Helvetica-Bold").fontSize(12).fillColor("#b00020")
      .text("REVERSED");
    doc.fillColor("#111111");
    keyValue(doc, "Reversal date", date(payment.reversedAt));
    keyValue(doc, "Reversal reason", payment.reversalReason || "-");
  }

  if (payment.notes) keyValue(doc, "Notes", payment.notes);

  doc.moveDown(1.5);
  doc.font("Helvetica").fontSize(8).fillColor("#666666")
    .text("This is a computer-generated payment receipt from Raithu Palu.", {
      align: "center",
    });
};

export const generatePaymentReceiptPdfBuffer = async (
  paymentId,
  customerId = null
) => {
  if (invalidId(paymentId)) {
    throw new Error("Invalid payment ID.");
  }

  const payment = await getPaymentForPdf(paymentId, customerId);
  if (!payment) throw new Error("Payment not found.");

  const customerName = payment.customer?.fullName || "Customer";
  const filename =
    `Raithu-Palu-Receipt-${safeFilePart(customerName)}-${String(payment._id).slice(-8)}.pdf`;

  return createPdfBuffer(filename, (doc) =>
    buildPaymentReceiptPdf(doc, payment)
  );
};

export const downloadPaymentReceiptPdf = async (req, res) => {
  try {
    const customerId =
      req.user.role === "CUSTOMER" ? req.user._id : null;

    const { buffer, filename } =
      await generatePaymentReceiptPdfBuffer(
        req.params.paymentId,
        customerId
      );

    res.setHeader("Content-Type", "application/pdf");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="${filename}"`
    );
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("Content-Length", buffer.length);

    return res.status(200).send(buffer);
  } catch (error) {
    if (error.message === "Invalid payment ID.") {
      return res.status(400).json({
        success: false,
        message: error.message,
      });
    }

    if (error.message === "Payment not found.") {
      return res.status(404).json({
        success: false,
        message: error.message,
      });
    }

    console.error("Download payment receipt PDF error:", error);
    return res.status(500).json({
      success: false,
      message: "Unable to generate the payment receipt PDF.",
    });
  }
};
