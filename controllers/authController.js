
const User = require("../models/User");
const School = require("../models/School");
const generateToken = require("../utils/generateToken");
const mongoose = require("mongoose");
const crypto = require("crypto")
const sendEmail = require("../utils/sendEmail");
// LOGIN
const login = async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({
        message: "Email and password are required."
      });
    }

    const user = await User.findOne({
      email: email.toLowerCase().trim()
    }).select("+password");

    if (!user || !(await user.comparePassword(password))) {
      return res.status(401).json({
        message: "Invalid email or password."
      });
    }

    if (!user.isActive) {
      return res.status(403).json({
        message: "Your account is inactive."
      });
    }

    if (user.role === "schooladmin") {
      const school = await School.findById(user.schoolId);

      if (!school || school.status !== "active") {
        return res.status(403).json({
          message: "Your school account is inactive."
        });
      }
    }

    const token = generateToken(user);

    res.json({
      success: true,
      message: "Login successful",
      token,
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
        schoolId: user.schoolId
      }
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// CREATE SCHOOL + SCHOOL ADMIN
const createSchool = async (req, res) => {
  let school;

  try {
    const { schoolName, schoolEmail, phone, address, adminName, adminEmail, password } = req.body;

    if (!schoolName || !schoolEmail || !adminName || !adminEmail || !password) {
      return res.status(400).json({
        message: "Please provide all required fields."
      });
    }

    if (password.length < 8) {
      return res.status(400).json({
        message: "Password must be at least 8 characters."
      });
    }

    const existingUser = await User.findOne({
      email: adminEmail.toLowerCase().trim()
    });

    if (existingUser) {
      return res.status(409).json({
        message: "Admin email already exists."
      });
    }

    school = await School.create({
      name: schoolName,
      email: schoolEmail,
      phone,
      address
    });

    const admin = await User.create({
      name: adminName,
      email: adminEmail,
      password,
      role: "schooladmin",
      schoolId: school._id
    });

    res.status(201).json({
      success: true,
      message: "School created successfully.",
      school,
      admin: {
        id: admin._id,
        name: admin.name,
        email: admin.email,
        role: admin.role
      }
    });
  } catch (error) {
    if (school) {
      await School.findByIdAndDelete(school._id);
    }

    res.status(500).json({ message: error.message });
  }
};

// GET ALL SCHOOLS
const getAllSchools = async (req, res) => {
  try {
    const schools = await School.find().sort({ createdAt: -1 }).lean();

    // Get all school admins
    const schoolIds = schools.map((school) => school._id);

    const admins = await User.find({
      schoolId: { $in: schoolIds },
      role: "schooladmin"
    }).select("name email role isActive schoolId");

    // Attach admin information with each school
    const result = schools.map((school) => {
      const admin = admins.find(
        (item) => item.schoolId?.toString() === school._id.toString()
      );

      return {
        ...school,
        admin: admin || null
      };
    });

    res.status(200).json({
      success: true,
      total: result.length,
      schools: result
    });

  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
};


// ACTIVATE / DEACTIVATE SCHOOL
const updateSchoolStatus = async (req, res) => {
  try {
    const { id } = req.params;
    const { status } = req.body;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        message: "Invalid school ID."
      });
    }

    if (!["active", "inactive"].includes(status)) {
      return res.status(400).json({
        message: "Status must be active or inactive."
      });
    }

    const school = await School.findById(id);

    if (!school) {
      return res.status(404).json({
        message: "School not found."
      });
    }

    school.status = status;
    await school.save();

    res.status(200).json({
      success: true,
      message: `School ${status} successfully.`,
      school
    });

  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
};


// UPDATE SCHOOL + SCHOOL ADMIN INFORMATION
const updateSchool = async (req, res) => {
  try {
    const { id } = req.params;

    const {
      schoolName,
      schoolEmail,
      phone,
      address,
      adminName,
      adminEmail,
      password
    } = req.body;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        message: "Invalid school ID."
      });
    }

    const school = await School.findById(id);

    if (!school) {
      return res.status(404).json({
        message: "School not found."
      });
    }

    // Find school admin
    const admin = await User.findOne({
      schoolId: school._id,
      role: "schooladmin"
    });

    if (!admin) {
      return res.status(404).json({
        message: "School admin not found."
      });
    }

    // Check school email uniqueness
    if (schoolEmail !== undefined) {
      const normalizedEmail = schoolEmail.toLowerCase().trim();

      const existingSchool = await School.findOne({
        email: normalizedEmail,
        _id: { $ne: school._id }
      });

      if (existingSchool) {
        return res.status(409).json({
          message: "School email already exists."
        });
      }

      school.email = normalizedEmail;
    }

    // Check admin email uniqueness
    if (adminEmail !== undefined) {
      const normalizedEmail = adminEmail.toLowerCase().trim();

      const existingAdmin = await User.findOne({
        email: normalizedEmail,
        _id: { $ne: admin._id }
      });

      if (existingAdmin) {
        return res.status(409).json({
          message: "Admin email already exists."
        });
      }

      admin.email = normalizedEmail;
    }

    // Update school information
    if (schoolName !== undefined) school.name = schoolName;
    if (phone !== undefined) school.phone = phone;
    if (address !== undefined) school.address = address;

    // Update admin information
    if (adminName !== undefined) admin.name = adminName;

    // Update password if provided
    if (password !== undefined && password !== "") {
      if (password.length < 8) {
        return res.status(400).json({
          message: "Password must be at least 8 characters."
        });
      }

      admin.password = password;
    }

    await school.save();
    await admin.save();

    res.status(200).json({
      success: true,
      message: "School and admin updated successfully.",

      school,

      admin: {
        id: admin._id,
        name: admin.name,
        email: admin.email,
        role: admin.role
      }
    });

  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
};



// =====================================
// FORGOT PASSWORD
// =====================================

 const forgotPassword = async (req, res) => {
  try {
    const { email } = req.body;

    if (!email) {
      return res.status(400).json({
        success: false,
        message: "Email is required",
      });
    }

    const user = await User.findOne({
      email: email.trim().toLowerCase(),
      isActive: true,
    });

    // Same response whether email exists or not
    const response = {
      success: true,
      message:
        "If an account exists with this email, a password reset link has been sent.",
    };

    if (!user) {
      return res.status(200).json(response);
    }

    // Generate secure random token
    const resetToken = crypto
      .randomBytes(32)
      .toString("hex");

    // Hash token before saving in MongoDB
    const hashedToken = crypto
      .createHash("sha256")
      .update(resetToken)
      .digest("hex");

    // Save hashed token and expiry
    user.resetPasswordToken = hashedToken;

    user.resetPasswordExpire =
      Date.now() + 10 * 60 * 1000;

    await user.save({ validateBeforeSave: false });

    // Create reset link
    const resetUrl =
      `${process.env.CLIENT_URL}/reset-password/${resetToken}`;

    try {
      await sendEmail({
        email: user.email,
        subject: "SchoolEase - Password Reset Request",

        message: `
          <div style="
            font-family: Arial, sans-serif;
            max-width: 500px;
            margin: auto;
            padding: 25px;
            border: 1px solid #eee;
            border-radius: 10px;
          ">

            <h2 style="color: #2563eb;">
              Reset Your Password
            </h2>

            <p>Hello ${user.name},</p>

            <p>
              We received a request to reset your
              SchoolEase account password.
            </p>

            <p>
              Click the button below to create
              a new password.
            </p>

            <a
              href="${resetUrl}"
              style="
                display: inline-block;
                padding: 12px 25px;
                background: #2563eb;
                color: white;
                text-decoration: none;
                border-radius: 6px;
              "
            >
              Reset Password
            </a>

            <p style="margin-top: 20px;">
              This link will expire in 10 minutes.
            </p>

            <p>
              If you did not request this password
              reset, you can ignore this email.
            </p>

            <p>Regards,<br/>SchoolEase Team</p>

          </div>
        `,
      });
    } catch (emailError) {
      // Remove token if email sending fails
      user.resetPasswordToken = undefined;
      user.resetPasswordExpire = undefined;

      await user.save({ validateBeforeSave: false });

      console.error("Email Error:", emailError);

      return res.status(500).json({
        success: false,
        message: "Unable to send reset email. Please try again.",
      });
    }

    return res.status(200).json(response);

  } catch (error) {
    console.error("Forgot Password Error:", error);

    return res.status(500).json({
      success: false,
      message: "Something went wrong",
    });
  }
};


// =====================================
// RESET PASSWORD
// =====================================

 const resetPassword = async (req, res) => {
  try {
    const { token } = req.params;
    const { password, confirmPassword } = req.body;

    if (!password || !confirmPassword) {
      return res.status(400).json({
        success: false,
        message: "Password and confirm password are required",
      });
    }

    if (password.length < 8) {
      return res.status(400).json({
        success: false,
        message: "Password must be at least 8 characters",
      });
    }

    if (password !== confirmPassword) {
      return res.status(400).json({
        success: false,
        message: "Passwords do not match",
      });
    }

    // Hash received token
    const hashedToken = crypto
      .createHash("sha256")
      .update(token)
      .digest("hex");

    // Find user with valid token
    const user = await User.findOne({
      resetPasswordToken: hashedToken,
      resetPasswordExpire: { $gt: Date.now() },
      isActive: true,
    });

    if (!user) {
      return res.status(400).json({
        success: false,
        message: "Invalid or expired reset link",
      });
    }

    // Update password
    user.password = password;

    // Clear reset token
    user.resetPasswordToken = undefined;
    user.resetPasswordExpire = undefined;

    // Save triggers bcrypt pre-save hook
    await user.save();

    return res.status(200).json({
      success: true,
      message: "Password reset successfully. Please login with your new password.",
    });

  } catch (error) {
    console.error("Reset Password Error:", error);

    return res.status(500).json({
      success: false,
      message: "Something went wrong",
    });
  }
};






module.exports = { login, createSchool ,updateSchool, updateSchoolStatus, getAllSchools, forgotPassword, resetPassword };
