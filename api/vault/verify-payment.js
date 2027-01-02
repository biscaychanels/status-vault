
const api = require("../../lib/api-handler");

const {
  saveActivatedUser,
  findActivatedUserByReference
} = require("../../lib/github-storage");

const PACKAGES = {
  starter: 100,
  expert: 6500
};

module.exports = api({
  methods: ["POST"],

  handler: async (req, res) => {
    const {
      reference,
      package: packageKey,
      customerName,
      email,
      phone,
      username
    } = req.body || {};

    const normalizedReference = String(reference || "").trim();
    const packageName = String(packageKey || "").toLowerCase();
    const expectedAmount = PACKAGES[packageName];
    const normalizedEmail = String(email || "").trim().toLowerCase();
    const normalizedName = String(customerName || "").trim();

    if (
      !normalizedReference ||
      !expectedAmount ||
      !normalizedName ||
      !normalizedEmail
    ) {
      return api.json(res, 400, {
        message: "Payment reference and account details are required."
      });
    }

    // First check whether the webhook has already activated this payment.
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

    const activatedUser = {
      username: String(username || "").trim(),
      name: normalizedName,
      email: normalizedEmail,
      phone: String(phone || "").trim(),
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
