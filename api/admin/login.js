
const api = require("../../lib/api-handler");

module.exports = api({
  methods: ["POST"],

  handler: async (req, res) => {
    const { username, password } = req.body || {};

    const adminUsername = process.env.ADMIN_USERNAME;
    const adminPassword = process.env.ADMIN_PASSWORD;

    if (!adminUsername || !adminPassword) {
      return api.json(res, 500, {
        message: "Admin login is not configured."
      });
    }

    if (username !== adminUsername || password !== adminPassword) {
      return api.json(res, 401, {
        message: "Incorrect username or password."
      });
    }

    const token = api.createAdminToken(adminUsername);

    return api.json(res, 200, {
      success: true,
      token,
      admin: { username: adminUsername }
    });
  }
});
