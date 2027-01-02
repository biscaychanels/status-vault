
const api = require("../api-handler");
const crypto = require("crypto");

const {
  findActivatedUserByIdentity
} = require("../github-storage");

function verifyPassword(password, storedHash) {
  return new Promise((resolve, reject) => {
    const parts = String(storedHash || "").split(":");

    if (parts.length !== 2) {
      return resolve(false);
    }

    const [salt, storedKey] = parts;

    if (
      !/^[a-f0-9]{32}$/i.test(salt) ||
      !/^[a-f0-9]{128}$/i.test(storedKey)
    ) {
      return resolve(false);
    }

    crypto.scrypt(password, salt, 64, (error, derivedKey) => {
      if (error) return reject(error);

      const expected = Buffer.from(storedKey, "hex");

      if (expected.length !== derivedKey.length) {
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
    const {
      identity,
      password
    } = req.body || {};

    const normalizedIdentity = String(identity || "").trim();
    const suppliedPassword = String(password || "");

    if (!normalizedIdentity || !suppliedPassword) {
      return api.json(res, 400, {
        message: "Email or phone number and password are required."
      });
    }

    if (normalizedIdentity.length > 254 || suppliedPassword.length > 256) {
      return api.json(res, 400, {
        message: "Invalid login details."
      });
    }

    const user = await findActivatedUserByIdentity(
      normalizedIdentity
    );

    if (!user || !user.password_hash) {
      return api.json(res, 401, {
        message: "Invalid login details."
      });
    }

    const passwordValid = await verifyPassword(
      suppliedPassword,
      user.password_hash
    );

    if (!passwordValid) {
      return api.json(res, 401, {
        message: "Invalid login details."
      });
    }

    const token = createSessionToken(user);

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
