const api = require("../../lib/api-handler");
const { saveActivatedUser } = require("../../lib/github-storage");

const PACKAGES = {
  starter: 3200,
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

    const packageName = String(packageKey || "").toLowerCase();
    const expectedAmount = PACKAGES[packageName];

    if (!reference || !expectedAmount || !customerName || !email) {
      return api.json(res, 400, {
        message: "Payment reference and account details are required."
      });
    }

    const secret = process.env.MOVANTRA_SECRET_KEY;

    if (!secret) {
      return api.json(res, 500, {
        message: "Payment service is not configured."
      });
    }

    const response = await fetch(
      `https://api.movantrapay.com/v1/paga/dynamic-accounts/${encodeURIComponent(reference)}`,
      {
        method: "GET",
        headers: {
          Authorization: `Bearer ${secret}`,
          "Content-Type": "application/json"
        }
      }
    );

    const result = await response.json();
    const payment = result.data || result;

    if (!response.ok) {
      return api.json(res, 502, {
        message: result.message || "Could not verify payment."
      });
    }

    if (String(payment.reference || "") !== String(reference)) {
      return api.json(res, 400, {
        message: "Payment reference mismatch."
      });
    }

    if (String(payment.status || "").toLowerCase() !== "paid") {
      return api.json(res, 402, {
        success: false,
        paid: false,
        status: payment.status || "pending",
        message: "Payment has not been confirmed yet."
      });
    }

    if (Number(payment.amount_kobo) !== expectedAmount * 100) {
      return api.json(res, 400, {
        message: "Payment amount does not match the selected package."
      });
    }

    const activatedUser = {
      username: username || "",
      name: customerName,
      email: String(email).trim().toLowerCase(),
      phone: phone || "",
      package: packageName,
      activation_amount: expectedAmount,
      payment_reference: reference,
      payment_status: "paid",
      activated: true,
      activated_at: new Date().toISOString()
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
