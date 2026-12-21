  const express = require("express");
  const cors = require("cors");
  const helmet = require("helmet");
  require("dotenv").config();

  const connectDB = require("./config/db");

  const authRoutes = require("./routes/authRoutes");
  const principalRoutes = require("./routes/principalRoutes");
  const teacherRoutes = require("./routes/teacherRoutes");
  const classRoutes = require("./routes/classRoutes");
  const studentRoutes = require("./routes/studentRoutes");
  const attendanceRoutes = require("./routes/attendanceRoutes");
  const teacherAttendanceRoutes = require("./routes/teacherAttendanceRoutes");
  const schoolEventRoutes = require("./routes/schoolEventRoutes");
  const subjectRoutes = require("./routes/subjectRoutes"); // NEW
  const examRoutes = require("./routes/examRoute");       // NEW
// const notificationRoutes = require("./routes/notificationRoutes");
const { requestMonitor ,initMonitoring } = require("./utils/monitor");
  const app = express();

  app.use(helmet());
  app.use(
    cors({
      origin: process.env.CLIENT_URL || "http://localhost:5173",
    })
  );
  app.use(express.json());
app.use(requestMonitor);   // sab routes se pehle
initMonitoring(); 
// ... baaki routes ...
  app.get("/", (req, res) => {
    res.json({
      success: true,
      message: "School Management API is running",
    });
  });

  app.use("/api/auth", authRoutes);
  app.use("/api/principals", principalRoutes);
  app.use("/api/teachers", teacherRoutes);
  app.use("/api/classes", classRoutes);
  app.use("/api/students", studentRoutes);

  // ATTENDANCE (sirf ek baar)
  app.use("/api/attendance", attendanceRoutes);
  app.use("/api/teacher-attendance", teacherAttendanceRoutes);
app.use("/api/staff", require("./routes/staffRoutes.js"));
  // SCHOOL CALENDAR
  app.use("/api/school-events", schoolEventRoutes);

  // EXAMS & RESULTS
  app.use("/api/subjects", subjectRoutes);
  app.use("/api/exams", examRoutes);
// app.use("/api/notifications", notificationRoutes);
app.use("/api/superadmin", require("./routes/superAdminRoutes"));

app.use("/api/system", require("./routes/systemRoutes"));
app.use("/api/reports", require("./routes/reportRoutes"));
app.use("/api/school-admin", require("./routes/schoolAdminRoutes"));
app.use("/api/notifications", require("./routes/notificationRoutes"));
  // 404
  app.use((req, res) => {
    res.status(404).json({
      success: false,
      message: `Route not found: ${req.method} ${req.originalUrl}`,
    });
  });

  // Global error handler
  app.use((err, req, res, next) => {
    console.error(err);
    res.status(err.status || 500).json({
      success: false,
      message: err.message || "Server error.",
    });
  });

  const startServer = async () => {
    await connectDB();

    const PORT = process.env.PORT || 5000;

    app.listen(PORT, () => {
      console.log(`Server running on port ${PORT}`);
    });
  };

  startServer();