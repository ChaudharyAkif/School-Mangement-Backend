// All result maths lives here: obtained marks, percentage, grade, pass/fail, rank.

const round2 = (n) => Math.round(n * 100) / 100;

// Grade scale (change here if your school uses another one)
const GRADE_SCALE = [
  { min: 80, grade: "A+" },
  { min: 70, grade: "A" },
  { min: 60, grade: "B" },
  { min: 50, grade: "C" },
  { min: 40, grade: "D" },
  { min: 0, grade: "E" },
];

const getGrade = (percentage, result) => {
  if (result === "pending") return "-";
  if (result === "fail") return "F";
  return GRADE_SCALE.find((g) => percentage >= g.min).grade;
};

// subjects: [{ subjectId, name, totalMarks }]
// marksMap: Map("studentId_subjectId" -> mark document)
const buildStudentResult = (student, subjects, marksMap, passPercentage) => {
  const rows = subjects.map((subject) => {
    const mark = marksMap.get(`${student._id}_${subject.subjectId}`);

    const absent = Boolean(mark?.isAbsent);
    const entered =
      Boolean(mark) && (absent || typeof mark.marksObtained === "number");

    const obtained = entered && !absent ? mark.marksObtained : 0;
    const passMarks = round2((subject.totalMarks * passPercentage) / 100);

    let status = "pending";
    if (entered) {
      status = absent ? "absent" : obtained >= passMarks ? "pass" : "fail";
    }

    return {
      subjectId: subject.subjectId,
      name: subject.name,
      totalMarks: subject.totalMarks,
      passMarks,
      obtained: entered ? obtained : null,
      isAbsent: absent,
      status,
    };
  });

  const totalMarks = rows.reduce((sum, r) => sum + r.totalMarks, 0);
  const obtainedMarks = round2(
    rows.reduce((sum, r) => sum + (r.obtained || 0), 0)
  );
  const percentage =
    totalMarks > 0 ? round2((obtainedMarks / totalMarks) * 100) : 0;

  let result = "pass";
  if (!rows.length || rows.some((r) => r.status === "pending")) {
    result = "pending"; // marks not fully entered
  } else if (rows.some((r) => r.status === "fail" || r.status === "absent")) {
    result = "fail"; // failed (or absent) in at least one subject
  }

  return {
    subjects: rows,
    totalMarks,
    obtainedMarks,
    percentage,
    result,
    grade: getGrade(percentage, result),
    rank: null,
  };
};

// Position in class: only passed students, same marks = same position
const assignRanks = (results) => {
  const passed = results
    .filter((r) => r.result === "pass")
    .sort((a, b) => b.obtainedMarks - a.obtainedMarks);

  let rank = 0;
  let previous = null;

  passed.forEach((r, index) => {
    if (r.obtainedMarks !== previous) {
      rank = index + 1;
      previous = r.obtainedMarks;
    }
    r.rank = rank;
  });
};

const summarize = (results) => {
  const passed = results.filter((r) => r.result === "pass").length;
  const failed = results.filter((r) => r.result === "fail").length;
  const pending = results.filter((r) => r.result === "pending").length;
  const completed = results.filter((r) => r.result !== "pending");

  const average = completed.length
    ? round2(
        completed.reduce((sum, r) => sum + r.percentage, 0) / completed.length
      )
    : 0;

  const topper = results
    .filter((r) => r.rank === 1)
    .map((r) => ({ name: r.student.name, percentage: r.percentage }));

  return {
    totalStudents: results.length,
    passed,
    failed,
    pending,
    passRate: completed.length ? round2((passed / completed.length) * 100) : 0,
    classAverage: average,
    topper,
  };
};

module.exports = { buildStudentResult, assignRanks, summarize, round2 };