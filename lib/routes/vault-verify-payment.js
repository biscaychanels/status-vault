

const api = require("../api-handler");
const crypto = require("crypto");

const {
  saveActivatedUser,
  findActivatedUserByReference,
  setUserPasswordForPaymentReference
} = require("../github-storage");

const PACKAGES = {
  starter: 100,
  expert: 6500
};

function hashPassword(password) {
  return new Promise((resolve, reject) => {
    const salt = crypto.randomBytes(16).toString("hex");

    crypto.scrypt(password, salt, 64, (error, derivedKey) => {
      if (error) return reject(error);

      resolve(`${salt}:${derivedKey.toString("hex")}`);
    });
  });
}

module.exports = api({
  methods: ["POST"],

  handler: async (req, res) => {
    const {
      reference,
      package: packageKey,
      customerName,
      email,
      phone,
      username,
      password
    } = req.body || {};

    const normalizedReference = String(reference || "").trim();
    const packageName = String(packageKey || "").toLowerCase();
    const expectedAmount = PACKAGES[packageName];
    const normalizedEmail = String(email || "").trim().toLowerCase();
    const normalizedName = String(customerName || "").trim();
    const normalizedPassword = String(password || "");

    if (
      !normalizedReference ||
      !expectedAmount ||
      !normalizedName ||
      !normalizedEmail ||
      normalizedPassword.length < 8
    ) {
      return api.json(res, 400, {
        message: "Payment reference and valid account details are required."
      });
    }

    const existingUser = await findActivatedUserByReference(
      normalizedReference
    );

    if (existingUser) {
      if (
        String(existingUser.email || "").trim().toLowerCase() !==
        normalizedEmail
      ) {
        return api.json(res, 400, {
          message: "Payment reference belongs to another account."
        });
      }

      if (
        String(existingUser.package || "").toLowerCase() !== packageName
      ) {
        return api.json(res, 400, {
          message: "Payment package does not match the activated account."
        });
      }

      const passwordHash = await hashPassword(normalizedPassword);

      await setUserPasswordForPaymentReference(
        normalizedReference,
        normalizedEmail,
        passwordHash
      );

      return api.json(res, 200, {
        success: true,
        paid: true,
        activated: true,
        alreadySaved: true,
        package: existingUser.package,
        amount: existingUser.activation_amount,
        message: "Payment was already verified and your account is activated."
      });
    }

    const secret = process.env.MOVANTRA_SECRET_KEY;

    if (!secret) {
      return api.json(res, 500, {
        message: "Payment service is not configured."
      });
    }

    const response = await fetch(
      `https://api.movantrapay.com/v1/paga/dynamic-accounts/${encodeURIComponent(normalizedReference)}`,
      {
        method: "GET",
        headers: {
          Authorization: `Bearer ${secret}`,
          "Content-Type": "application/json"
        }
      }
    );

    const result = await response.json();

    if (!response.ok) {
      return api.json(res, 502, {
        message: result.message || "Could not verify payment."
      });
    }

    const payment = result.account || result.data || result;

    const returnedReference = String(
      payment.reference || result.reference || ""
    ).trim();

    if (
      returnedReference &&
      returnedReference !== normalizedReference
    ) {
      return api.json(res, 400, {
        message: "Payment reference mismatch."
      });
    }

    const paymentStatus = String(
      payment.mode || payment.payment_status || payment.status || ""
    ).toLowerCase();

    const isPaid =
      paymentStatus === "paid" ||
      Boolean(payment.paid_at);

    if (!isPaid) {
      return api.json(res, 402, {
        success: false,
        paid: false,
        status: paymentStatus || "pending",
        message: "Payment has not been confirmed yet."
      });
    }

    if (Number(payment.amount_kobo) !== expectedAmount * 100) {
      return api.json(res, 400, {
        message: "Payment amount does not match the selected package."
      });
    }

    const paidEmail = String(
      payment.customer_email || payment.email || ""
    ).trim().toLowerCase();

    if (paidEmail && paidEmail !== normalizedEmail) {
      return api.json(res, 400, {
        message: "Payment customer email does not match the registered email."
      });
    }

    const paidName = String(
      payment.customer_name || payment.name || ""
    ).trim();

    if (
      paidName &&
      paidName.toLowerCase() !== normalizedName.toLowerCase()
    ) {
      return api.json(res, 400, {
        message: "Payment customer name does not match the registered name."
      });
    }

    const passwordHash = await hashPassword(normalizedPassword);

    const activatedUser = {
      username: String(username || "").trim(),
      name: normalizedName,
      email: normalizedEmail,
      phone: String(phone || "").trim(),
      password_hash: passwordHash,
      package: packageName,
      activation_amount: expectedAmount,
      payment_reference: normalizedReference,
      payment_status: "paid",
      activated: true,
      activated_at: payment.paid_at || new Date().toISOString()
    };

    const saved = await saveActivatedUser(activatedUser);

    return api.json(res, 200, {
      success: true,
      paid: true,
      activated: true,
      alreadySaved: saved.alreadySaved,
      package: packageName,
      amount: expectedAmount,
      message: "Payment verified and account activated successfully."
    });
  }
});
