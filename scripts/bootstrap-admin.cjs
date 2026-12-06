const { createHash } = require("node:crypto");
const { applicationDefault, initializeApp } = require("firebase-admin/app");
const { getAuth } = require("firebase-admin/auth");
const { getDatabase } = require("firebase-admin/database");

const PROJECT_ID = "system-1-3c69a";
const DATABASE_URL = "https://system-1-3c69a-default-rtdb.firebaseio.com";
const DB_ROOT = "wadi_bina_system";

function authEmailForUsername(username) {
  const normalized = String(username || "").trim().toLowerCase();
  if (!normalized) throw new Error("BOOTSTRAP_ADMIN_USERNAME is required.");
  const digest = createHash("sha256").update(normalized, "utf8").digest("hex");
  return `wb-${digest}@${PROJECT_ID}.firebaseapp.com`;
}

async function main() {
  const username = process.env.BOOTSTRAP_ADMIN_USERNAME?.trim();
  const password = process.env.BOOTSTRAP_ADMIN_PASSWORD;
  if (!username || !password || password.length < 6) {
    throw new Error(
      "Set BOOTSTRAP_ADMIN_USERNAME and a BOOTSTRAP_ADMIN_PASSWORD of at least 6 characters."
    );
  }
  if (!process.env.GOOGLE_APPLICATION_CREDENTIALS) {
    throw new Error("Set GOOGLE_APPLICATION_CREDENTIALS to a service-account JSON file.");
  }

  const app = initializeApp({
    credential: applicationDefault(),
    projectId: PROJECT_ID,
    databaseURL: DATABASE_URL
  });
  const auth = getAuth(app);
  const database = getDatabase(app);
  const usersRef = database.ref(`${DB_ROOT}/users`);

  try {
    const currentUsers = await usersRef.get();
    if (currentUsers.exists() && Object.keys(currentUsers.val() || {}).length > 0) {
      throw new Error("A user profile already exists; refusing to create another bootstrap owner.");
    }

    const user = await auth.createUser({
      email: authEmailForUsername(username),
      password,
      displayName: username
    });

    try {
      await usersRef.child(user.uid).set({
        uid: user.uid,
        username,
        role: "مالك",
        branch: "جميع الفروع",
        active: true,
        hidden: false,
        createdAt: new Date().toISOString()
      });
    } catch (err) {
      await auth.deleteUser(user.uid);
      throw err;
    }

    console.log(`Created the initial owner account for username "${username}".`);
  } finally {
    await app.delete();
  }
}

main().catch(err => {
  console.error(err.message);
  process.exitCode = 1;
});
