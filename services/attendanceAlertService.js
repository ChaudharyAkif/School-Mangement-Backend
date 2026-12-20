
const Attendance = require("../models/Attendance");
const TeacherAttendance = require("../models/TeacherAttendance");
const Student = require("../models/Student");
const User = require("../models/User");
const Notification = require("../models/Notification");

// Current month start and next month start
const getMonthRange = () => {
  const now = new Date();

  const start = new Date(
    now.getFullYear(),
    now.getMonth(),
    1
  );

  const end = new Date(
    now.getFullYear(),
    now.getMonth() + 1,
    1
  );

  return { start, end };
};

// Create notification for multiple recipients
const createAlerts = async ({
  schoolId,
  recipients,
  type,
  title,
  message,
  relatedId,
  alertKey,
}) => {
  if (!recipients.length) return;

  const notifications = recipients.map((recipientId) => ({
    schoolId,
    recipientId,
    type,
    title,
    message,
    relatedId,
    alertKey,
  }));

  await Notification.bulkWrite(
    notifications.map((notification) => ({
      updateOne: {
        filter: {
          recipientId: notification.recipientId,
          alertKey: notification.alertKey,
        },
        update: {
          $setOnInsert: notification,
        },
        upsert: true,
      },
    })),
    { ordered: false }
  );
};

// Get school admin and principal users
const getSchoolRecipients = async (schoolId, roles) => {
  const users = await User.find({
    schoolId,
    role: { $in: roles },
    isActive: true,
  }).select("_id");

  return users.map((user) => user._id);
};

// TEACHER ABSENCE ALERT
const checkTeacherAbsence = async (teacherId, schoolId) => {
  const { start, end } = getMonthRange();

  const count = await TeacherAttendance.countDocuments({
    teacherId,
    schoolId,
    status: "absent",
    date: { $gte: start, $lt: end },
  });

  if (count <= 2) return;

  const teacher = await User.findOne({
    _id: teacherId,
    schoolId,
    role: "teacher",
  }).select("name");

  if (!teacher) return;

  const recipients = await getSchoolRecipients(
    schoolId,
    ["schooladmin"]
  );

  const monthKey = `${start.getFullYear()}-${start.getMonth() + 1}`;

  await createAlerts({
    schoolId,
    recipients,
    type: "teacher_absence",
    title: "Teacher Absence Alert",
    message: `${teacher.name} has been absent ${count} times this month.`,
    relatedId: teacherId,
    alertKey: `teacher-${teacherId}-${monthKey}`,
  });
};

// STUDENT ABSENCE ALERT
const checkStudentAbsence = async (studentId, schoolId) => {
  const { start, end } = getMonthRange();

  const count = await Attendance.countDocuments({
    studentId,
    schoolId,
    status: "absent",
    date: { $gte: start, $lt: end },
  });

  if (count <= 10) return;

  const student = await Student.findOne({
    _id: studentId,
    schoolId,
    isActive: true,
  }).select("name rollNumber");

  if (!student) return;

  const recipients = await getSchoolRecipients(
    schoolId,
    ["schooladmin", "principal"]
  );

  const monthKey = `${start.getFullYear()}-${start.getMonth() + 1}`;

  await createAlerts({
    schoolId,
    recipients,
    type: "student_absence",
    title: "Student Absence Alert",
    message: `${student.name} (Roll No: ${student.rollNumber}) has been absent ${count} times this month.`,
    relatedId: studentId,
    alertKey: `student-${studentId}-${monthKey}`,
  });
};

module.exports = {
  checkTeacherAbsence,
  checkStudentAbsence,
};
