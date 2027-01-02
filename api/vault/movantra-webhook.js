
const api = require("../../lib/api-handler");
const crypto = require("crypto");
const { saveActivatedUser } = require("../../lib/github-storage");

const PACKAGES = {
  10000: { name: "starter", amount: 100 },
  650000: { name: "expert", amount: 6500 }
};

async function readRawBody(req) {
  const chunks = [];

  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }

  return Buffer.concat(chunks);
}

const handler = api({
  methods: ["POST"],

  handler: async (req, res) => {
    const secret = process.env.MOVANTRA_SECRET_KEY;

    if (!secret) {
      return api.json(res, 500, {
        message: "Webhook secret is not configured."
      });
    }

    const signature = String(
      req.headers["x-movantra-signature"] || ""
    ).trim();

    const event = String(
      req.headers["x-movantra-event"] || ""
    ).trim();

    if (!signature || !event) {
      return api.json(res, 401, {
        message: "Missing webhook signature or event."
      });
    }

    const rawBody = await readRawBody(req);

    const expectedSignature = crypto
      .createHmac("sha512", secret)
      .update(rawBody)
      .digest("hex");

    const received = Buffer.from(signature, "hex");
    const expected = Buffer.from(expectedSignature, "hex");

    if (
      received.length !== expected.length ||
      !crypto.timingSafeEqual(received, expected)
    ) {
      return api.json(res, 401, {
        message: "Invalid webhook signature."
      });
    }

    let payload;

    try {
      payload = JSON.parse(rawBody.toString("utf8"));
    } catch {
      return api.json(res, 400, {
        message: "Invalid webhook payload."
      });
    }

    if (event !== "charge.success") {
      return api.json(res, 200, {
        success: true,
        received: true,
        ignored: true
      });
    }

    const payment = payload.data || payload;

    const reference = String(payment.reference || "").trim();
    const amountKobo = Number(
      payment.amount_kobo ?? payment.amount
    );

    const packageInfo = PACKAGES[amountKobo];

    const status = String(payment.status || "").toLowerCase();

    if (
      status &&
      !["paid", "success", "successful", "succeeded"].includes(status)
    ) {
      return api.json(res, 400, {
        message: "Webhook payment status is not successful."
      });
    }

    const customerName = String(
      payment.customer_name || payment.name || ""
    ).trim();

    const email = String(
      payment.customer_email || payment.email || ""
    ).trim().toLowerCase();

    if (!reference || !packageInfo || !customerName || !email) {
      return api.json(res, 400, {
        message: "Required successful payment details are missing."
      });
    }

    const activatedUser = {
      username: String(payment.username || "").trim(),
      name: customerName,
      email,
      phone: String(
        payment.customer_phone || payment.phone || ""
      ).trim(),
      package: packageInfo.name,
      activation_amount: packageInfo.amount,
      payment_reference: reference,
      payment_status: "paid",
      activated: true,
      activated_at: payment.paid_at || new Date().toISOString()
    };

    const saved = await saveActivatedUser(activatedUser);

    return api.json(res, 200, {
      success: true,
      received: true,
      activated: true,
      alreadySaved: saved.alreadySaved,
      message: "Successful payment webhook processed."
    });
  }
});

handler.config = {
  api: {
    bodyParser: false
  }
};

module.exports = handler;
