

const routes = {
  "admin/login": require("../lib/routes/admin-login"),
  "auth/login": require("../lib/routes/auth-login"),
  "vault/create-account": require("../lib/routes/vault-create-account"),
  "vault/verify-payment": require("../lib/routes/vault-verify-payment"),
  "vault/movantra-webhook": require("../lib/routes/vault-movantra-webhook")
};

async function readBody(req) {
  const chunks = [];

  for await (const chunk of req) {
    chunks.push(
      Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    );
  }

  return Buffer.concat(chunks);
}

module.exports = async function handler(req, res) {
  const rawPath = req.query?.path;

  const routePath = Array.isArray(rawPath)
    ? rawPath.join("/")
    : String(rawPath || "").replace(/^\/+|\/+$/g, "");

  const route = routes[routePath];

  if (!route) {
    return res.status(404).json({
      message: "API endpoint not found."
    });
  }

  if (routePath !== "vault/movantra-webhook") {
    if (["POST", "PUT", "PATCH"].includes(req.method)) {
      try {
        const rawBody = await readBody(req);

        req.body = rawBody.length
          ? JSON.parse(rawBody.toString("utf8"))
          : {};
      } catch (error) {
        return res.status(400).json({
          message: "Invalid JSON request body."
        });
      }
    }
  }

  return route(req, res);
};

module.exports.config = {
  api: {
    bodyParser: false
  }
};
