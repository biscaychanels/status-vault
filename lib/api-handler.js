
const crypto = require("crypto");

function json(res, status, data) {
  return res.status(status).json(data);
}

function getSecret() {
  return process.env.ADMIN_TOKEN_SECRET || process.env.ADMIN_PASSWORD;
}

function createAdminToken(username) {
  const secret = getSecret();
  if (!secret) throw new Error("Admin token secret is missing.");

  const payload = Buffer.from(JSON.stringify({
    username,
    exp: Date.now() + 7 * 24 * 60 * 60 * 1000
  })).toString("base64url");

  const signature = crypto
    .createHmac("sha256", secret)
    .update(payload)
    .digest("hex");

  return `${payload}.${signature}`;
}

function verifyAdminToken(req) {
  const secret = getSecret();
  if (!secret) return false;

  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  const parts = token.split(".");

  if (parts.length !== 2) return false;

  const [payload, signature] = parts;

  const expected = crypto
    .createHmac("sha256", secret)
    .update(payload)
    .digest("hex");

  const a = Buffer.from(signature);
  const b = Buffer.from(expected);

  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return false;
  }

  try {
    const data = JSON.parse(
      Buffer.from(payload, "base64url").toString("utf8")
    );

    return !!data.username && data.exp > Date.now();
  } catch {
    return false;
  }
}

function apiHandler(options = {}) {
  return async function handler(req, res) {
    res.setHeader("Cache-Control", "no-store");

    const methods = options.methods || ["GET"];

    if (!methods.includes(req.method)) {
      res.setHeader("Allow", methods.join(", "));
      return json(res, 405, { message: "Method not allowed." });
    }

    if (options.admin && !verifyAdminToken(req)) {
      return json(res, 401, { message: "Admin authentication required." });
    }

    try {
      return await options.handler(req, res);
    } catch (error) {
      console.error("API error:", error);
      return json(res, 500, {
        message: "Something went wrong. Please try again."
      });
    }
  };
}

apiHandler.json = json;
apiHandler.createAdminToken = createAdminToken;
apiHandler.verifyAdminToken = verifyAdminToken;

module.exports = apiHandler;
