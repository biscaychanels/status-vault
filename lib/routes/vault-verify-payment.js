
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
      !normalizedPassword
    ) {
      return api.json(res, 400, {
        message: "Payment reference and valid account details are required."
      });
    }

    if (
      normalizedReference.length > 150 ||
      normalizedEmail.length > 254 ||
      normalizedPassword.length > 256
    ) {
      return api.json(res, 400, {
        message: "Invalid account details."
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

      // Existing credentials must never be overwritten.
      if (existingUser.password_hash) {
        return api.json(res, 409, {
          success: false,
          activated: true,
          message: "This account already has a password. Please log in."
        });
      }

      const passwordHash = await hashPassword(normalizedPassword);

      const passwordSaved = await setUserPasswordForPaymentReference(
        normalizedReference,
        normalizedEmail,
        passwordHash
      );

      if (!passwordSaved) {
        return api.json(res, 409, {
          success: false,
          activated: true,
          message: "A password has already been set for this account. Please log in."
        });
      }

      return api.json(res, 200, {
        success: true,
        paid: true,
        activated: true,
        alreadySaved: true,
        package: existingUser.package,
        amount: existingUser.activation_amount,
        message: "Your account is activated and your password has been saved."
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

    // If a webhook saved the account concurrently, ensure the
    // initial password is attached without overwriting credentials.
    if (saved.alreadySaved && !saved.user?.password_hash) {
      const passwordSaved = await setUserPasswordForPaymentReference(
        normalizedReference,
        normalizedEmail,
        passwordHash
      );

      if (!passwordSaved) {
        return api.json(res, 409, {
          success: false,
          activated: true,
          message: "A password has already been set. Please log in."
        });
      }
    }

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
