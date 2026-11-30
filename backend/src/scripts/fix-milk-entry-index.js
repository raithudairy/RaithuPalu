import dotenv from "dotenv";
import mongoose from "mongoose";

dotenv.config();

// Prevent Mongoose from automatically creating indexes during this migration.
mongoose.set("autoIndex", false);

const migrate = async () => {
  try {
    if (!process.env.MONGODB_URI) {
      throw new Error("MONGODB_URI is missing from environment variables");
    }

    // Import after disabling automatic index creation.
    const { default: MilkEntry } = await import("../models/MilkEntry.js");

    await mongoose.connect(process.env.MONGODB_URI);

    const collection = MilkEntry.collection;

    console.log("Connected to MongoDB.");

    // Older records may not contain isDeleted.
    // Treat them as active so they remain covered by the new unique index.
    const backfill = await collection.updateMany(
      { isDeleted: { $exists: false } },
      { $set: { isDeleted: false } }
    );

    console.log(`Legacy records updated: ${backfill.modifiedCount}`);

    // Refuse to change the index if active duplicates already exist.
    const duplicates = await collection
      .aggregate([
        { $match: { isDeleted: false } },
        {
          $group: {
            _id: {
              customer: "$customer",
              deliveryDate: "$deliveryDate",
              session: "$session",
            },
            count: { $sum: 1 },
          },
        },
        { $match: { count: { $gt: 1 } } },
        { $limit: 10 },
      ])
      .toArray();

    if (duplicates.length > 0) {
      throw new Error(
        "Active duplicate entries exist. Index migration stopped without dropping the existing index."
      );
    }

    const indexName = "unique_customer_date_session";
    const indexes = await collection.indexes();
    const existingIndex = indexes.find((index) => index.name === indexName);

    const alreadyMigrated =
      existingIndex?.unique === true &&
      existingIndex?.partialFilterExpression?.isDeleted === false;

    if (alreadyMigrated) {
      console.log("The partial unique index is already configured.");
    } else {
      if (existingIndex) {
        console.log("Dropping the old unique index...");
        await collection.dropIndex(indexName);
      }

      console.log("Creating the new partial unique index...");

      await collection.createIndex(
        {
          customer: 1,
          deliveryDate: 1,
          session: 1,
        },
        {
          unique: true,
          name: indexName,
          partialFilterExpression: {
            isDeleted: false,
          },
        }
      );
    }

    const verifiedIndexes = await collection.indexes();
    const verifiedIndex = verifiedIndexes.find(
      (index) => index.name === indexName
    );

    if (
      !verifiedIndex ||
      verifiedIndex.unique !== true ||
      verifiedIndex.partialFilterExpression?.isDeleted !== false
    ) {
      throw new Error("Index verification failed.");
    }

    console.log("Migration completed successfully.");
    console.log("Verified: unique active customer/date/session entries.");
    console.log("Deleted milk-entry records have been preserved.");
  } catch (error) {
    console.error("Migration failed:", error.message);
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
};

migrate();