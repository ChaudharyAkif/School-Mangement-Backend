
require("dotenv").config();

const mongoose = require("mongoose");
const User = require("../models/User");
const connectDB = require("../config/db");

const createSuperAdmin = async () => {
  try {
    await connectDB();

    const email = process.env.SUPER_ADMIN_EMAIL;

    const existingAdmin = await User.findOne({ email });

    if (existingAdmin) {
      console.log("Super Admin already exists.");
      return;
    }

    await User.create({
      name: "Super Admin",
      email,
      password: process.env.SUPER_ADMIN_PASSWORD,
      role: "superadmin",
      schoolId: null
    });

    console.log("Super Admin created successfully.");
  } catch (error) {
    console.error(error.message);
  } finally {
    await mongoose.disconnect();
  }
};

createSuperAdmin();
