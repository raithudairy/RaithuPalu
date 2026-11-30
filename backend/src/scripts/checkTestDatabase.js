
import mongoose from "mongoose";

const uri = process.env.MONGODB_TEST_URI;

const REQUIRED_DATABASE = "raithu_palu_test";

const checkTestDatabase = async () => {
  try {
    if (!uri) {
      throw new Error("MONGODB_TEST_URI is missing.");
    }

    const parsedUri = new URL(uri);

    const databaseName = decodeURIComponent(
      parsedUri.pathname.replace(/^\/+/, "")
    );

    if (databaseName !== REQUIRED_DATABASE) {
      throw new Error(
        `Unsafe database name "${databaseName}". Expected "${REQUIRED_DATABASE}".`
      );
    }

    console.log("Database safety check passed.");
    console.log(`Target database: ${databaseName}`);

    await mongoose.connect(uri, {
      serverSelectionTimeoutMS: 10000
    });

    console.log("MongoDB test database connected.");

    const hello = await mongoose.connection.db.admin().command({
      hello: 1
    });

    if (!hello.setName && hello.msg !== "isdbgrid") {
      throw new Error(
        "This MongoDB deployment does not appear to support transactions. Use an Atlas replica set or a replica-set deployment."
      );
    }

    console.log("MongoDB transaction support detected.");
    console.log("Test database connection check passed.");
  } catch (error) {
    console.error("Test database check failed:", error.message);
    process.exitCode = 1;
  } finally {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
      console.log("Test database connection closed.");
    }
  }
};

checkTestDatabase();
