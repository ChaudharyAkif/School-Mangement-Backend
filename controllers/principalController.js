
const mongoose = require("mongoose");
const User = require("../models/User");

// Get School ID from logged-in School Admin
const getSchoolId = (req) => {
  return req.user.schoolId?._id || req.user.schoolId;
};

// Validate Principal ID and find Principal in same school
const findPrincipal = async (req, res) => {
  const { id } = req.params;

  if (!mongoose.Types.ObjectId.isValid(id)) {
    return null;
  }

  return User.findOne({
    _id: id,
    schoolId: getSchoolId(req),
    role: "principal"
  });
};


// ===================================
// CREATE PRINCIPAL
// ===================================

const createPrincipal = async (req, res) => {
  try {
    const { name, email, password } = req.body;
    const schoolId = getSchoolId(req);

    if (!name?.trim() || !email?.trim() || !password) {
      return res.status(400).json({
        success: false,
        message: "All fields are required."
      });
    }

    if (password.length < 8) {
      return res.status(400).json({
        success: false,
        message: "Password must be at least 8 characters."
      });
    }

    const normalizedEmail = email.toLowerCase().trim();

    const existingUser = await User.findOne({
      email: normalizedEmail
    });

    if (existingUser) {
      return res.status(409).json({
        success: false,
        message: "Email already exists."
      });
    }

    const principalCount = await User.countDocuments({
      schoolId,
      role: "principal"
    });

    if (principalCount >= 3) {
      return res.status(400).json({
        success: false,
        message: "Maximum 3 principals allowed."
      });
    }

    const principal = await User.create({
      name: name.trim(),
      email: normalizedEmail,
      password,
      role: "principal",
      schoolId,
      isActive: true,
      createdBy: req.user._id || req.user.id
    });

    return res.status(201).json({
      success: true,
      message: "Principal created successfully.",
      principal: {
        id: principal._id,
        name: principal.name,
        email: principal.email,
        role: principal.role,
        isActive: principal.isActive,
        createdAt: principal.createdAt
      }
    });

  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "Email already exists."
      });
    }

    return res.status(500).json({
      success: false,
      message: error.message
    });
  }
};


// ===================================
// GET ALL PRINCIPALS
// ===================================

const getAllPrincipals = async (req, res) => {
  try {
    const principals = await User.find({
      schoolId: getSchoolId(req),
      role: "principal"
    })
      .select("-password")
      .sort({ createdAt: -1 });

    return res.status(200).json({
      success: true,
      count: principals.length,
      principals
    });

  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message
    });
  }
};


// ===================================
// GET SINGLE PRINCIPAL
// ===================================

const getPrincipalById = async (req, res) => {
  try {
    const principal = await findPrincipal(req, res);

    if (!principal) {
      return res.status(404).json({
        success: false,
        message: "Principal not found."
      });
    }

    return res.status(200).json({
      success: true,
      principal
    });

  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message
    });
  }
};


// ===================================
// UPDATE PRINCIPAL
// ===================================

const updatePrincipal = async (req, res) => {
  try {
    const { name, email } = req.body;

    const principal = await findPrincipal(req, res);

    if (!principal) {
      return res.status(404).json({
        success: false,
        message: "Principal not found."
      });
    }

    if (name !== undefined) {
      if (typeof name !== "string" || !name.trim()) {
        return res.status(400).json({
          success: false,
          message: "Valid name is required."
        });
      }

      principal.name = name.trim();
    }

    if (email !== undefined) {
      if (typeof email !== "string" || !email.trim()) {
        return res.status(400).json({
          success: false,
          message: "Valid email is required."
        });
      }

      const normalizedEmail = email.toLowerCase().trim();

      const existingUser = await User.findOne({
        email: normalizedEmail,
        _id: { $ne: principal._id }
      });

      if (existingUser) {
        return res.status(409).json({
          success: false,
          message: "Email already exists."
        });
      }

      principal.email = normalizedEmail;
    }

    await principal.save();

    return res.status(200).json({
      success: true,
      message: "Principal updated successfully.",
      principal: {
        id: principal._id,
        name: principal.name,
        email: principal.email,
        isActive: principal.isActive
      }
    });

  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "Email already exists."
      });
    }

    return res.status(500).json({
      success: false,
      message: error.message
    });
  }
};


// ===================================
// DELETE PRINCIPAL
// ===================================

const deletePrincipal = async (req, res) => {
  try {
    const principal = await findPrincipal(req, res);

    if (!principal) {
      return res.status(404).json({
        success: false,
        message: "Principal not found."
      });
    }

    await User.deleteOne({
      _id: principal._id
    });

    return res.status(200).json({
      success: true,
      message: "Principal deleted successfully."
    });

  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message
    });
  }
};


// ===================================
// CHANGE PRINCIPAL PASSWORD
// ===================================

const changePrincipalPassword = async (req, res) => {
  try {
    const { newPassword } = req.body;

    if (
      typeof newPassword !== "string" ||
      newPassword.length < 8
    ) {
      return res.status(400).json({
        success: false,
        message: "Password must be at least 8 characters."
      });
    }

    const principal = await findPrincipal(req, res);

    if (!principal) {
      return res.status(404).json({
        success: false,
        message: "Principal not found."
      });
    }

    // User model pre-save middleware hashes the password
    principal.password = newPassword;

    await principal.save();

    return res.status(200).json({
      success: true,
      message: "Principal password changed successfully."
    });

  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message
    });
  }
};


// ===================================
// ACTIVATE / DEACTIVATE PRINCIPAL
// ===================================

const updatePrincipalStatus = async (req, res) => {
  try {
    const { isActive } = req.body;

    if (typeof isActive !== "boolean") {
      return res.status(400).json({
        success: false,
        message: "isActive must be true or false."
      });
    }

    const principal = await findPrincipal(req, res);

    if (!principal) {
      return res.status(404).json({
        success: false,
        message: "Principal not found."
      });
    }

    principal.isActive = isActive;

    await principal.save();

    return res.status(200).json({
      success: true,
      message: isActive
        ? "Principal activated successfully."
        : "Principal deactivated successfully.",
      principal: {
        id: principal._id,
        name: principal.name,
        isActive: principal.isActive
      }
    });

  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message
    });
  }
};


module.exports = {
  createPrincipal,
  getAllPrincipals,
  getPrincipalById,
  updatePrincipal,
  deletePrincipal,
  changePrincipalPassword,
  updatePrincipalStatus
};
