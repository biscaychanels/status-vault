
const api = require("../../lib/api-handler");
const crypto = require("crypto");

const PACKAGES = {
  starter: 3200,
  expert: 6500
};

module.exports = api({
  methods: ["POST"],

  handler: async (req, res) => {
    const {
      package: packageKey,
      customerName,
      email,
      phone
    } = req.body || {};

    const amount = PACKAGES[String(packageKey || "").toLowerCase()];

    if (!amount || !customerName || !email) {
      return api.json(res, 400, {
        message: "Package, customer name and email are required."
      });
    }

    const secret = process.env.MOVANTRA_SECRET_KEY;

    if (!secret) {
      return api.json(res, 500, {
        message: "Payment service is not configured."
      });
    }

    const reference = "sv_" + crypto.randomBytes(12).toString("hex");

    const response = await fetch(
      "https://api.movantrapay.com/v1/paga/dynamic-accounts",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${secret}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          amount_kobo: amount * 100,
          customer_name: customerName,
          customer_email: email,
          customer_phone: phone || undefined,
          reference,
          expiry_minutes: 30
        })
      }
    );

    const result = await response.json();

    if (!response.ok || !result.status) {
      return api.json(res, response.status || 502, {
        message: result.message || "Could not create payment account."
      });
    }

    return api.json(res, 200, {
      success: true,
      reference: result.reference,
      account_number: result.account_number,
      account_name: result.account_name,
      bank_name: result.bank_name,
      amount_kobo: result.amount_kobo,
      expires_at: result.expires_at
    });
  }
});
