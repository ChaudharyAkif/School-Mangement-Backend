// routes/systemRoutes.js
const express = require("express");
const router = express.Router();
const { reportClientError } = require("../controllers/superAdminSystemController");

// Frontend yahan errors bhejta hai (login ki zaroorat nahi)
router.post("/client-error", reportClientError);

module.exports = router;