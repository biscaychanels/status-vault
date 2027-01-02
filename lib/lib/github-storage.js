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
    method: "GET",
    headers: headers()
  });

  if (response.status === 404) {
    return {
      users: [],
      sha: null
    };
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

  return {
    users,
    sha: file.sha
  };
}

async function saveActivatedUser(user) {
  if (!user || !user.email || !user.payment_reference) {
    throw new Error("Valid activated user details are required.");
  }

  const { users, sha } = await readUsers();

  const existingByReference = users.find(
    item => item.payment_reference === user.payment_reference
  );

  if (existingByReference) {
    return {
      success: true,
      alreadySaved: true,
      user: existingByReference
    };
  }

  const existingIndex = users.findIndex(
    item => String(item.email).toLowerCase() ===
      String(user.email).toLowerCase()
  );

  if (existingIndex !== -1) {
    users[existingIndex] = {
      ...users[existingIndex],
      ...user,
      activated: true,
      updated_at: new Date().toISOString()
    };
  } else {
    users.push({
      ...user,
      activated: true,
      created_at: new Date().toISOString()
    });
  }

  const content = Buffer.from(
    JSON.stringify(users, null, 2)
  ).toString("base64");

  const response = await fetch(API_URL, {
    method: "PUT",
    headers: headers(),
    body: JSON.stringify({
      message: "Update activated StatusVault accounts",
      content,
      ...(sha ? { sha } : {})
    })
  });

  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new Error(
      error.message || "Could not save activated account to GitHub."
    );
  }

  return {
    success: true,
    alreadySaved: false
  };
}

module.exports = {
  readUsers,
  saveActivatedUser
};
