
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

async function writeUsers(users, message) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const { sha } = await readUsers();

    const response = await fetch(API_URL, {
      method: "PUT",
      headers: headers(),
      body: JSON.stringify({
        message,
        content: Buffer.from(
          JSON.stringify(users, null, 2)
        ).toString("base64"),
        ...(sha ? { sha } : {})
      })
    });

    if (response.ok) return true;

    if (response.status !== 409 && response.status !== 422) {
      const error = await response.json().catch(() => ({}));
      throw new Error(error.message || "Could not update account storage.");
    }
  }

  throw new Error("Account storage conflict. Please retry.");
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

async function findActivatedUserByIdentity(identity) {
  if (!identity) return null;

  const normalized = String(identity).trim().toLowerCase();
  const digits = normalized.replace(/\D/g, "");
  const { users } = await readUsers();

  return users.find(user =>
    user.activated === true &&
    String(user.payment_status || "").toLowerCase() === "paid" &&
    (
      String(user.email || "").trim().toLowerCase() === normalized ||
      (digits.length > 0 &&
        String(user.phone || "").replace(/\D/g, "") === digits) ||
      String(user.username || "").trim().toLowerCase() === normalized
    )
  ) || null;
}

async function saveActivatedUser(user) {
  if (!user?.email || !user?.payment_reference) {
    throw new Error("Valid activated user details are required.");
  }

  const email = String(user.email).trim().toLowerCase();

  for (let attempt = 0; attempt < 3; attempt++) {
    const { users, sha } = await readUsers();

    const existingReferenceIndex = users.findIndex(
      item => String(item.payment_reference || "").trim() ===
        String(user.payment_reference).trim()
    );

    if (existingReferenceIndex !== -1) {
      const existingReference = users[existingReferenceIndex];

      if (String(existingReference.email || "").trim().toLowerCase() !== email) {
        throw new Error("Payment reference is already linked to another account.");
      }

      // Preserve an existing password hash.
      if (existingReference.password_hash || !user.password_hash) {
        return {
          success: true,
          alreadySaved: true,
          user: existingReference
        };
      }

      // The webhook may have saved the account before verification.
      // Attach the password hash supplied by the verified payment flow.
      users[existingReferenceIndex] = {
        ...existingReference,
        password_hash: user.password_hash
      };

      const updateResponse = await fetch(API_URL, {
        method: "PUT",
        headers: headers(),
        body: JSON.stringify({
          message: "Complete StatusVault account credentials",
          content: Buffer.from(
            JSON.stringify(users, null, 2)
          ).toString("base64"),
          ...(sha ? { sha } : {})
        })
      });

      if (updateResponse.ok) {
        return {
          success: true,
          alreadySaved: true,
          passwordSaved: true
        };
      }

      if (updateResponse.status !== 409 && updateResponse.status !== 422) {
        const error = await updateResponse.json().catch(() => ({}));
        throw new Error(error.message || "Could not update account credentials.");
      }

      continue;
    }

    const existingEmail = users.find(
      item => String(item.email || "").trim().toLowerCase() === email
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

async function setUserPasswordForPaymentReference(
  reference,
  email,
  passwordHash
) {
  if (!reference || !email || !passwordHash) {
    throw new Error("Payment reference, email and password hash are required.");
  }

  const normalizedEmail = String(email).trim().toLowerCase();

  for (let attempt = 0; attempt < 3; attempt++) {
    const { users, sha } = await readUsers();

    const index = users.findIndex(user =>
      String(user.payment_reference || "").trim() === String(reference).trim() &&
      String(user.email || "").trim().toLowerCase() === normalizedEmail &&
      user.activated === true &&
      String(user.payment_status || "").toLowerCase() === "paid"
    );

    if (index === -1) {
      throw new Error("Activated account could not be found.");
    }

    users[index] = {
      ...users[index],
      password_hash: passwordHash
    };

    const response = await fetch(API_URL, {
      method: "PUT",
      headers: headers(),
      body: JSON.stringify({
        message: "Save StatusVault account credentials",
        content: Buffer.from(
          JSON.stringify(users, null, 2)
        ).toString("base64"),
        ...(sha ? { sha } : {})
      })
    });

    if (response.ok) return true;

    if (response.status !== 409 && response.status !== 422) {
      const error = await response.json().catch(() => ({}));
      throw new Error(error.message || "Could not save account credentials.");
    }
  }

  throw new Error("Account storage conflict. Please retry.");
}

module.exports = {
  readUsers,
  saveActivatedUser,
  findActivatedUserByReference,
  findActivatedUserByIdentity,
  setUserPasswordForPaymentReference
};
