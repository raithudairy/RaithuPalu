import dotenv from "dotenv";
import connectDB from "../config/db.js";
import User from "../models/User.js";
import CustomerAccount from "../models/CustomerAccount.js";

dotenv.config();

const backfillCustomerAccounts = async () => {
  try {
    await connectDB();

    const customers = await User.find(
      { role: "CUSTOMER" },
      { _id: 1 }
    ).lean();

    let createdCount = 0;
    let existingCount = 0;

    for (const customer of customers) {
      const existingAccount = await CustomerAccount.findOne({
        customer: customer._id,
      }).lean();

      if (existingAccount) {
        existingCount++;
        continue;
      }

      try {
        await CustomerAccount.create({
          customer: customer._id,
          availableCredit: 0,
          currency: "INR",
        });

        createdCount++;
      } catch (error) {
        // Handle a concurrent creation or an existing unique-index entry.
        if (error.code === 11000) {
          existingCount++;
          continue;
        }

        throw error;
      }
    }

    console.log("\nCustomer account backfill completed.");
    console.log(`Total customers: ${customers.length}`);
    console.log(`Accounts created: ${createdCount}`);
    console.log(`Accounts already existing: ${existingCount}`);
  } catch (error) {
    console.error("Customer account backfill failed:", error.message);
    process.exitCode = 1;
  } finally {
    await (await import("mongoose")).default.disconnect();
  }
};

backfillCustomerAccounts();