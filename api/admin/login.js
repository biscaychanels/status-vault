
const crypto = require("crypto");
const { promisify } = require("util");

const scrypt = promisify(crypto.scrypt);

function createToken(username) {
  const now = Math.floor(Date.now() / 1000);

  const payload = Buffer.from(JSON.stringify({
    sub: username,
    role: "admin",
    iat: now,
    exp: now + 12 * 60 * 60
  })).toString("base64url");

  const signature = crypto
    .createHmac("sha256", process.env.ADMIN_PASSWORD_HASH)
    .update(payload)
    .digest("base64url");

  return `${payload}.${signature}`;
}

async function verifyPassword(password, storedHash) {
  const parts = storedHash.split("$");

  if (parts.length !== 3 || parts[0] !== "scrypt") {
    throw new Error("Invalid ADMIN_PASSWORD_HASH format.");
  }

  const [, salt, expectedHex] = parts;

  if (!salt || !/^[a-f0-9]+$/i.test(expectedHex)) {
    throw new Error("Invalid password hash configuration.");
  }

  const expected = Buffer.from(expectedHex, "hex");
  const actual = await scrypt(password, salt, expected.length);

  return expected.length === actual.length &&
    crypto.timingSafeEqual(expected, actual);
}

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");

  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ message: "Method not allowed." });
  }

  try {
    const username = process.env.ADMIN_USERNAME;
    const passwordHash = process.env.ADMIN_PASSWORD_HASH;

    if (!username || !passwordHash) {
      return res.status(500).json({
        message: "Admin authentication is not configured."
      });
    }

    const { username: submittedUsername, password } = req.body || {};

    if (
      typeof submittedUsername !== "string" ||
      typeof password !== "string" ||
      !submittedUsername.trim() ||
      !password
    ) {
      return res.status(400).json({
        message: "Enter your username and password."
      });
    }

    const usernameMatches = submittedUsername.trim() === username;

    const passwordMatches = await verifyPassword(password, passwordHash);

    if (!usernameMatches || !passwordMatches) {
      return res.status(401).json({
        message: "Incorrect username or password."
      });
    }

    return res.status(200).json({
      success: true,
      token: createToken(username),
      admin: { username }
    });

  } catch (error) {
    console.error("Admin login error:", error.message);

    return res.status(500).json({
      message: "Unable to authenticate admin."
    });
  }
};
