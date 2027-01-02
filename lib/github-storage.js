
const OWNER = process.env.GITHUB_OWNER;
const REPO = process.env.GITHUB_REPO;
const TOKEN = process.env.GITHUB_TOKEN;

const FILE_PATH = "data/users.json";
const API_URL = `https://api.github.com/repos/${OWNER}/${REPO}/contents/${FILE_PATH}`;

function headers() {
  return {
    Authorization: `Bearer ${TOKEN}`,
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "Content-Type": "application/json"
  };
}

async function readUsers() {
  if (!OWNER || !REPO || !TOKEN) {
    throw new Error("GitHub storage environment variables are missing.");
  }

  const response = await fetch(API_URL, {
    headers: headers()
  });

  if (response.status === 404) {
    return { users: [], sha: null };
  }

  if (!response.ok) {
    throw new Error("Could not read activated accounts from GitHub.");
  }

  const file = await response.json();

  const content = Buffer.from(
    file.content.replace(/\n/g, ""),
    "base64"
  ).toString("utf8");

  let users;

  try {
    users = JSON.parse(content);
  } catch {
    throw new Error("GitHub users file contains invalid JSON.");
  }

  if (!Array.isArray(users)) {
    throw new Error("GitHub users file must contain an array.");
  }

  return { users, sha: file.sha };
}

async function findActivatedUserByReference(reference) {
  if (!reference) return null;

  const { users } = await readUsers();

  return users.find(user =>
    String(user.payment_reference || "").trim() ===
      String(reference).trim() &&
    user.activated === true &&
    String(user.payment_status || "").toLowerCase() === "paid"
  ) || null;
}

async function saveActivatedUser(user) {
  if (!user?.email || !user?.payment_reference) {
    throw new Error("Valid activated user details are required.");
  }

  const email = String(user.email).trim().toLowerCase();

  for (let attempt = 0; attempt < 3; attempt++) {
    const { users, sha } = await readUsers();

    const existingReference = users.find(
      item => item.payment_reference === user.payment_reference
    );

    if (existingReference) {
      if (String(existingReference.email).toLowerCase() !== email) {
        throw new Error("Payment reference is already linked to another account.");
      }

      return {
        success: true,
        alreadySaved: true,
        user: existingReference
      };
    }

    const existingEmail = users.find(
      item => String(item.email).trim().toLowerCase() === email
    );

    if (existingEmail) {
      throw new Error("An account with this email already exists.");
    }

    const activatedUser = {
      ...user,
      email,
      activated: true,
      created_at: new Date().toISOString()
    };

    users.push(activatedUser);

    const response = await fetch(API_URL, {
      method: "PUT",
      headers: headers(),
      body: JSON.stringify({
        message: "Add activated StatusVault account",
        content: Buffer.from(
          JSON.stringify(users, null, 2)
        ).toString("base64"),
        ...(sha ? { sha } : {})
      })
    });

    if (response.ok) {
      return { success: true, alreadySaved: false };
    }

    if (response.status !== 409 && response.status !== 422) {
      const error = await response.json().catch(() => ({}));
      throw new Error(error.message || "Could not save activated account.");
    }
  }

  throw new Error("Account storage conflict. Please retry.");
}

module.exports = {
  readUsers,
  saveActivatedUser,
  findActivatedUserByReference
};
