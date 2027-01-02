
const api = require("../api-handler");
const crypto = require("crypto");

const {
  findActivatedUserByIdentity
} = require("../github-storage");

function verifyPassword(password, storedHash) {
  return new Promise((resolve, reject) => {
    const parts = String(storedHash || "").split(":");

    if (parts.length !== 2) {
      console.error("[AUTH LOGIN] Password hash format invalid.");
      return resolve(false);
    }

    const [salt, storedKey] = parts;

    if (
      !/^[a-f0-9]{32}$/i.test(salt) ||
      !/^[a-f0-9]{128}$/i.test(storedKey)
    ) {
      console.error("[AUTH LOGIN] Password hash structure invalid.");
      return resolve(false);
    }

    crypto.scrypt(password, salt, 64, (error, derivedKey) => {
      if (error) return reject(error);

      const expected = Buffer.from(storedKey, "hex");

      if (expected.length !== derivedKey.length) {
        console.error("[AUTH LOGIN] Derived key length mismatch.");
        return resolve(false);
      }

      resolve(crypto.timingSafeEqual(derivedKey, expected));
    });
  });
}

function createSessionToken(user) {
  const secret =
    process.env.SESSION_TOKEN_SECRET ||
    process.env.ADMIN_TOKEN_SECRET;

  if (!secret) {
    console.error("[AUTH LOGIN] Session token secret missing.");
    throw new Error("Session token secret is not configured.");
  }

  const now = Date.now();

  const payload = Buffer.from(JSON.stringify({
    email: user.email,
    username: user.username || "",
    iat: now,
    exp: now + (7 * 24 * 60 * 60 * 1000)
  })).toString("base64url");

  const signature = crypto
    .createHmac("sha256", secret)
    .update(payload)
    .digest("hex");

  return `${payload}.${signature}`;
}

module.exports = api({
  methods: ["POST"],

  handler: async (req, res) => {
    console.log("[AUTH LOGIN] Login request received.");

    const { identity, password } = req.body || {};

    const normalizedIdentity = String(identity || "").trim();
    const suppliedPassword = String(password || "");

    if (!normalizedIdentity || !suppliedPassword) {
      console.log("[AUTH LOGIN] Missing login fields.");

      return api.json(res, 400, {
        message: "Email or phone number and password are required."
      });
    }

    if (
      normalizedIdentity.length > 254 ||
      suppliedPassword.length > 256
    ) {
      console.log("[AUTH LOGIN] Input length validation failed.");

      return api.json(res, 400, {
        message: "Invalid login details."
      });
    }

    let user;

    try {
      user = await findActivatedUserByIdentity(
        normalizedIdentity
      );
    } catch (error) {
      console.error(
        "[AUTH LOGIN] Account lookup failed:",
        error.message
      );

      throw error;
    }

    if (!user) {
      console.log("[AUTH LOGIN] Account not found or not activated.");

      return api.json(res, 401, {
        message: "Invalid login details."
      });
    }

    console.log("[AUTH LOGIN] Account found.");
    console.log("[AUTH LOGIN] Password hash present:", !!user.password_hash);
    console.log(
      "[AUTH LOGIN] Account activated:",
      user.activated === true
    );
    console.log(
      "[AUTH LOGIN] Payment status:",
      user.payment_status || "missing"
    );

    if (!user.password_hash) {
      console.log("[AUTH LOGIN] Account has no stored password hash.");

      return api.json(res, 401, {
        message: "Invalid login details."
      });
    }

    const passwordValid = await verifyPassword(
      suppliedPassword,
      user.password_hash
    );

    if (!passwordValid) {
      console.log("[AUTH LOGIN] Password verification failed.");

      return api.json(res, 401, {
        message: "Invalid login details."
      });
    }

    console.log("[AUTH LOGIN] Password verification successful.");

    const token = createSessionToken(user);

    console.log("[AUTH LOGIN] Session token created successfully.");

    return api.json(res, 200, {
      success: true,
      token,
      redirect: "dashboard.html",
      user: {
        username: user.username || "",
        fullName: user.name || user.fullName || "",
        email: user.email,
        phone: user.phone || "",
        package: user.package,
        packageName:
          String(user.package || "").toLowerCase() === "expert"
            ? "Expert Vault"
            : "Starter Vault"
      }
    });
  }
});
