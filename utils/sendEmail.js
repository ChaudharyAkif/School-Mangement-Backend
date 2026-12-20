const nodemailer = require("nodemailer");

const transporter = nodemailer.createTransport({
  service: "gmail",
  auth: {
    user: process.env.EMAIL_USER,
    pass: process.env.EMAIL_PASS,
  },
});

const sendEmail = async (options) => {

    console.log("Email transporter created" ,process.env.EMAIL_USER, process.env.EMAIL_PASS)
  await transporter.sendMail({
    from: `"SchoolEase" <${process.env.EMAIL_USER}>`,
    to: options.email,
    subject: options.subject,
    html: options.message,
  });
};

module.exports = sendEmail;