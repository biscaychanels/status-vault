
const crypto = require("crypto");

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");

  if (req.method !== "POST") {
    return res.status(405).json({ message: "Method not allowed." });
  }

  const { username, password } = req.body || {};

  const adminUsername = process.env.ADMIN_USERNAME;
  const adminPassword = process.env.ADMIN_PASSWORD;

  if (!adminUsername || !adminPassword) {
    return res.status(500).json({
      message: "Admin login is not configured."
    });
  }

  if (username !== adminUsername || password !== adminPassword) {
    return res.status(401).json({
      message: "Incorrect username or password."
    });
  }

  const token = crypto.randomBytes(32).toString("hex");

  return res.status(200).json({
    success: true,
    token,
    admin: { username: adminUsername }
  });
};
