const User = require("../models/User");
const School = require("../models/School");
const Student = require("../models/Student");
const Class = require("../models/Class");
const Attendance = require("../models/Attendance");
const TeacherAttendance = require("../models/TeacherAttendance");
const SchoolEvent = require("../models/SchoolEvent");
const Notification = require("../models/Notification");
const {
  parseDate,
  todayString,
  getHoliday,
} = require("../utils/schoolCalendar");

const MAX_PRINCIPALS = 3;

const getSchoolId = (req) => req.user.schoolId?._id || req.user.schoolId;

const countByStatus = (records) => {
  const counts = { present: 0, absent: 0, leave: 0 };
  for (const r of records) {
    if (r.status in counts) counts[r.status] += 1;
  }
  return counts;
};

// ===================================
// DASHBOARD STATS
// GET /api/school-admin/dashboard
// ===================================

const getDashboardStats = async (req, res) => {
  try {
    const schoolId = getSchoolId(req);
    const today = parseDate(todayString());

    const [
      school,
      principals,
      teachers,
      students,
      classes,
      classesWithoutTeacher,
      studentRecords,
      teacherRecords,
      studentHoliday,
      teacherHoliday,
      upcomingEvents,
      unreadAlerts,
    ] = await Promise.all([
      School.findById(schoolId).select("name studentLimit status").lean(),
      User.countDocuments({ schoolId, role: "principal", isActive: true }),
      User.countDocuments({ schoolId, role: "teacher", isActive: true }),
      Student.countDocuments({ schoolId, isActive: true }),
      Class.countDocuments({ schoolId, isActive: true }),
      Class.countDocuments({ schoolId, isActive: true, teacherId: null }),
      Attendance.find({ schoolId, date: today }).select("status").lean(),
      TeacherAttendance.find({ schoolId, date: today }).select("status").lean(),
      getHoliday(schoolId, today, "students"),
      getHoliday(schoolId, today, "teachers"),
      SchoolEvent.find({ schoolId, endDate: { $gte: today } })
        .sort({ startDate: 1 })
        .limit(5)
        .select("title type startDate endDate studentsOff teachersOff")
        .lean(),
      Notification.countDocuments({
        schoolId,
        recipientId: req.user.id,
        isRead: false,
      }),
    ]);

    if (!school) {
      return res.status(404).json({
        success: false,
        message: "School not found.",
      });
    }

    return res.status(200).json({
      success: true,
      school: { name: school.name, status: school.status },
      counts: {
        principals,
        principalLimit: MAX_PRINCIPALS,
        teachers,
        students,
        studentLimit: school.studentLimit,
        classes,
        classesWithoutTeacher,
      },
      today: {
        date: todayString(),
        studentsOff: Boolean(studentHoliday),
        teachersOff: Boolean(teacherHoliday),
        holidayTitle: (studentHoliday || teacherHoliday)?.title || null,
        studentAttendance: {
          marked: studentRecords.length,
          ...countByStatus(studentRecords),
        },
        teacherAttendance: {
          marked: teacherRecords.length,
          ...countByStatus(teacherRecords),
        },
      },
      upcomingEvents,
      unreadAlerts,
    });
  } catch (error) {
    console.error("Dashboard Stats Error:", error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

// ===================================
// SCHOOL PROFILE
// ===================================

// GET /api/school-admin/school
const getMySchool = async (req, res) => {
  try {
    const school = await School.findById(getSchoolId(req)).lean();

    if (!school) {
      return res.status(404).json({
        success: false,
        message: "School not found.",
      });
    }

    return res.status(200).json({ success: true, school });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

// PUT /api/school-admin/school
// Admin sirf name / phone / address badal sakta hai.
// Email, status aur studentLimit super admin ke paas hain.
const updateMySchool = async (req, res) => {
  try {
    const { name, phone, address } = req.body;

    const school = await School.findById(getSchoolId(req));

    if (!school) {
      return res.status(404).json({
        success: false,
        message: "School not found.",
      });
    }

    if (name !== undefined) {
      if (typeof name !== "string" || !name.trim()) {
        return res.status(400).json({
          success: false,
          message: "School name cannot be empty.",
        });
      }
      school.name = name.trim();
    }

    if (phone !== undefined) {
      if (typeof phone !== "string") {
        return res.status(400).json({
          success: false,
          message: "Phone must be text.",
        });
      }
      school.phone = phone.trim();
    }

    if (address !== undefined) {
      if (typeof address !== "string") {
        return res.status(400).json({
          success: false,
          message: "Address must be text.",
        });
      }
      school.address = address.trim();
    }

    await school.save();

    return res.status(200).json({
      success: true,
      message: "School profile updated successfully.",
      school,
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

// ===================================
// CHANGE MY OWN PASSWORD
// PATCH /api/school-admin/change-password
// ===================================

const changeMyPassword = async (req, res) => {
  try {
    const { currentPassword, newPassword, confirmPassword } = req.body;

    if (!currentPassword || !newPassword || !confirmPassword) {
      return res.status(400).json({
        success: false,
        message: "All password fields are required.",
      });
    }

    if (typeof newPassword !== "string" || newPassword.length < 8) {
      return res.status(400).json({
        success: false,
        message: "New password must be at least 8 characters.",
      });
    }

    if (newPassword !== confirmPassword) {
      return res.status(400).json({
        success: false,
        message: "Passwords do not match.",
      });
    }

    if (newPassword === currentPassword) {
      return res.status(400).json({
        success: false,
        message: "New password must be different from the current one.",
      });
    }

    const admin = await User.findOne({
      _id: req.user.id,
      schoolId: getSchoolId(req),
      role: "schooladmin",
    }).select("+password");

    if (!admin) {
      return res.status(404).json({
        success: false,
        message: "User not found.",
      });
    }

    if (!(await admin.comparePassword(currentPassword))) {
      return res.status(401).json({
        success: false,
        message: "Current password is incorrect.",
      });
    }

    admin.password = newPassword; // pre-save hook hash karega
    await admin.save();

    return res.status(200).json({
      success: true,
      message: "Password changed successfully.",
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

module.exports = {
  getDashboardStats,
  getMySchool,
  updateMySchool,
  changeMyPassword,
};

// ============================================================
// routes/schoolAdminRoutes.js
// ============================================================
// const router = require("express").Router();
// const { protect, authorize } = require("../middleware/authMiddleware");
// const c = require("../controllers/schoolAdminController");
//
// router.use(protect, authorize("schooladmin"));
//
// router.get("/dashboard", c.getDashboardStats);
// router.get("/school", c.getMySchool);
// router.put("/school", c.updateMySchool);
// router.patch("/change-password", c.changeMyPassword);
//
// module.exports = router;
//
// app.js:
// app.use("/api/school-admin", require("./routes/schoolAdminRoutes"));