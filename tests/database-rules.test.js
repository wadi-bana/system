const fs = require("node:fs");
const path = require("node:path");
const { after, before, test } = require("node:test");
const {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
} = require("@firebase/rules-unit-testing");
const { get, ref, set } = require("firebase/database");

const rules = fs.readFileSync(
  path.resolve(__dirname, "../firebase.database.rules.json"),
  "utf8"
);

let testEnv;

before(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: "demo-wadi-bina",
    database: { rules },
  });
  await testEnv.withSecurityRulesDisabled(async (context) => {
    const database = context.database();
    await set(ref(database, "users/ajmanEmployee"), {
      active: true,
      role: "employee",
      branchId: "ajman",
    });
    await set(ref(database, "users/owner"), {
      active: true,
      role: "owner",
      branchId: "all",
    });
    await set(ref(database, "branches/ajman/operations/trips/trip-1"), {
      branchId: "ajman",
      createdByUid: "ajmanEmployee",
    });
    await set(ref(database, "branches/bani_yas/operations/trips/trip-2"), {
      branchId: "bani_yas",
      createdByUid: "owner",
    });
  });
});

after(async () => {
  await testEnv.cleanup();
});

test("unauthenticated clients cannot read or write application data", async () => {
  const database = testEnv.unauthenticatedContext().database();

  await assertFails(get(ref(database, "branches/ajman/operations/trips")));
  await assertFails(set(ref(database, "systemUnifiedData"), { trips: [] }));
});

test("an employee can read their own branch but not another branch", async () => {
  const database = testEnv
    .authenticatedContext("ajmanEmployee", {
      role: "employee",
      branchId: "ajman",
    })
    .database();

  await assertSucceeds(get(ref(database, "branches/ajman/operations/trips")));
  await assertFails(
    get(ref(database, "branches/bani_yas/operations/trips"))
  );
});

test("an employee cannot create an administrative trip record", async () => {
  const database = testEnv
    .authenticatedContext("ajmanEmployee", {
      role: "employee",
      branchId: "ajman",
    })
    .database();

  await assertFails(
    set(ref(database, "branches/ajman/operations/trips/trip-3"), {
      branchId: "ajman",
      createdByUid: "ajmanEmployee",
    })
  );
});

test("an owner can create a record with its verified branch and uid", async () => {
  const database = testEnv
    .authenticatedContext("owner", {
      role: "owner",
      branchId: "all",
    })
    .database();

  await assertSucceeds(
    set(ref(database, "branches/ajman/operations/trips/trip-3"), {
      branchId: "ajman",
      createdByUid: "owner",
    })
  );
  await assertFails(
    set(ref(database, "branches/ajman/operations/trips/trip-4"), {
      branchId: "bani_yas",
      createdByUid: "owner",
    })
  );
});
