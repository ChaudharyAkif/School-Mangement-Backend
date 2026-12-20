
const jwt = require("jsonwebtoken");

const generateToken = (user) => {
  return jwt.sign(
    {
      id: user._id,
      role: user.role,
      schoolId: user.schoolId
    },
    process.env.JWT_SECRET,
    { expiresIn: "5d" }
  );
};

module.exports = generateToken;
