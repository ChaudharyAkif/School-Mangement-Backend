
const jwt = require("jsonwebtoken");
const User = require("../models/User");
const School = require("../models/School");

const protect = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;

    if (!authHeader?.startsWith("Bearer ")) {
      return res.status(401).json({
        message: "Token required."
      });
    }

    const token = authHeader.split(" ")[1];
    const decoded = jwt.verify(token, process.env.JWT_SECRET);

    const user = await User.findById(decoded.id);

    if (!user || !user.isActive) {
      return res.status(401).json({
        message: "Account inactive or not found."
      });
    }

    if (user.role !== decoded.role) {
      return res.status(401).json({
        message: "Invalid token."
      });
    }

    if (user.role !== "superadmin") {
      if (
        !user.schoolId ||
        String(user.schoolId) !== String(decoded.schoolId)
      ) {
        return res.status(401).json({
          message: "Invalid school access."
        });
      }

      const school = await School.findById(user.schoolId);

      if (!school || school.status !== "active") {
        return res.status(403).json({
          message: "School is inactive."
        });
      }
    }

    req.user = {
      id: user._id,
      name: user.name,
      email: user.email,
      role: user.role,
      schoolId: user.schoolId,
      principalId: user.principalId
    };

    next();

  } catch (error) {
    return res.status(401).json({
      message: "Invalid or expired token."
    });
  }
};

const authorize = (...roles) => {
  return (req, res, next) => {
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({
        message: "Permission denied."
      });
    }

    next();
  };
};

module.exports = { protect, authorize };
