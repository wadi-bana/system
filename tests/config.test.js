const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.resolve(__dirname, "..");

test("Firebase deploy uses the authenticated, branch-scoped rules", () => {
  const firebaseConfig = JSON.parse(
    fs.readFileSync(path.join(root, "firebase.json"), "utf8")
  );
  const rulesPath = path.join(root, firebaseConfig.database.rules);
  const rules = JSON.parse(fs.readFileSync(rulesPath, "utf8")).rules;

  assert.equal(firebaseConfig.database.rules, "firebase.database.rules.json");
  assert.equal(rules[".read"], false);
  assert.equal(rules[".write"], false);
  assert.ok(rules.branches);
});

test("the legacy rules file fails closed if selected by mistake", () => {
  const rules = JSON.parse(
    fs.readFileSync(path.join(root, "database.rules.json"), "utf8")
  ).rules;

  assert.equal(rules[".read"], false);
  assert.equal(rules[".write"], false);
});

test("the app and Firebase CLI target the same project without hostname forwarding", () => {
  const firebaseProject = JSON.parse(
    fs.readFileSync(path.join(root, ".firebaserc"), "utf8")
  ).projects.default;
  const page = fs.readFileSync(path.join(root, "2index.html"), "utf8");
  const configuredProject = page.match(/projectId:\s*"([^"]+)"/);

  assert.ok(configuredProject);
  assert.equal(firebaseProject, configuredProject[1]);
  assert.doesNotMatch(page, /wadibana\.system\.github\.io/);
});
