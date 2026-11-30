import mongoose from "mongoose";
import MilkEntry from "../models/MilkEntry.js";

export const getMyMilkEntries = async (req, res) => {
  try {
    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, Number.parseInt(req.query.limit, 10) || 20));
    const filter = {
      customer: new mongoose.Types.ObjectId(req.user._id),
      isDeleted: { $ne: true },
    };

    const month = req.query.month;
    const currentMonth = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
    }).format(new Date());
    const selectedMonth = month || currentMonth;

    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(selectedMonth)) {
      return res.status(400).json({ success: false, message: "Invalid month. Use YYYY-MM." });
    }

    const registrationDate = req.user.createdAt;
    const registrationMonth = `${registrationDate.getUTCFullYear()}-${String(registrationDate.getUTCMonth() + 1).padStart(2, "0")}`;

    if (selectedMonth < registrationMonth) {
      return res.status(400).json({ success: false, message: "You cannot view milk history from before your registration month." });
    }

    if (selectedMonth > currentMonth) {
      return res.status(400).json({ success: false, message: "Future months are not available." });
    }

    const [year, monthNumber] = selectedMonth.split("-").map(Number);
    const monthStart = new Date(Date.UTC(year, monthNumber - 1, 1));
    const nextMonthStart = new Date(Date.UTC(year, monthNumber, 1));
    filter.deliveryDate = { $gte: monthStart, $lt: nextMonthStart };

    const [entries, total] = await Promise.all([
      MilkEntry.find(filter)
        .select("deliveryDate session quantity pricePerLitre amount")
        .sort({ deliveryDate: -1, session: 1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      MilkEntry.countDocuments(filter),
    ]);

    const summary = await MilkEntry.aggregate([
      { $match: filter },
      {
        $group: {
          _id: null,
          totalQuantity: { $sum: "$quantity" },
          totalAmount: { $sum: "$amount" },
          entryCount: { $sum: 1 },
        },
      },
    ]);

    return res.status(200).json({
      success: true,
      data: {
        entries,
        registrationDate: req.user.createdAt,
        selectedMonth,
        summary: {
          totalQuantity: Number((summary[0]?.totalQuantity || 0).toFixed(2)),
          totalAmount: Number((summary[0]?.totalAmount || 0).toFixed(2)),
          entryCount: summary[0]?.entryCount || 0,
        },
        pagination: {
          page,
          limit,
          total,
          totalPages: Math.ceil(total / limit),
        },
      },
    });
  } catch (error) {
    console.error("Get customer milk history error:", error);
    return res.status(500).json({ success: false, message: "Failed to retrieve milk history." });
  }
};
