const api = require("../../lib/api-handler");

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
      phone
    } = req.body || {};

    const packageName = String(packageKey || "").toLowerCase();
    const expectedAmount = PACKAGES[packageName];

    if (
      !reference ||
      !expectedAmount ||
      !customerName ||
      !email
    ) {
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

    if (!response.ok) {
      return api.json(res, 502, {
        message: result.message || "Could not verify payment."
      });
    }

    const payment = result.data || result;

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

    return api.json(res, 200, {
      success: true,
      paid: true,
      reference,
      package: packageName,
      customer: {
        name: customerName,
        email,
        phone: phone || ""
      },
      amount: expectedAmount,
      message: "Payment verified successfully."
    });
  }
});
