
const express = require("express");
const router = express.Router();

const {
  protect,
  authorize
} = require("../middleware/authMiddleware");

const {
  createPrincipal,
  getAllPrincipals,
  getPrincipalById,
  updatePrincipal,
  deletePrincipal,
  changePrincipalPassword,
  updatePrincipalStatus
} = require("../controllers/principalController");

// All routes require School Admin authentication
router.use(protect, authorize("schooladmin"));

router.post("/", createPrincipal);

router.get("/", getAllPrincipals);

router.get("/:id", getPrincipalById);

router.put("/:id", updatePrincipal);

router.delete("/:id", deletePrincipal);

router.patch("/:id/password", changePrincipalPassword);

router.patch("/:id/status", updatePrincipalStatus);

module.exports = router;
