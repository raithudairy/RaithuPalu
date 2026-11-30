
import express from "express";

import {
  registerCustomer,
  loginUser,
} from "../controllers/authController.js";

const router = express.Router();

// Customer registration
router.post("/register", registerCustomer);

// Customer and admin login
router.post("/login", loginUser);

export default router;
