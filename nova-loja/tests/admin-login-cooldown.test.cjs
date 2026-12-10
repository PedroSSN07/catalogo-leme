const assert = require("node:assert/strict");
const fs = require("node:fs");
const test = require("node:test");
const vm = require("node:vm");

const script = fs.readFileSync(require.resolve("../js/admin-login-cooldown.js"), "utf8");

function setup(storageOverride) {
  const memory = new Map();
  const storage = storageOverride ?? {
    getItem: key => memory.get(key) ?? null,
    setItem: (key, value) => memory.set(key, value),
  };
  let clock = 0;
  const newPage = () => {
    const context = { window: {} };
    vm.runInNewContext(script, context);
    return context.window.AdminLoginCooldown.create(storage, () => clock);
  };
  return { newPage, advance: milliseconds => { clock += milliseconds; }, memory };
}

test("each group of three failures produces a pause of 5, 10 and 15 seconds", () => {
  const { newPage, advance } = setup();
  const login = newPage();
  for (const expected of [5, 10, 15]) {
    assert.equal(login.recordFailure().attemptsLeft, 2);
    assert.equal(login.recordFailure().attemptsLeft, 1);
    assert.equal(login.recordFailure().waitSeconds, expected);
    advance((expected - 1) * 1000 + 999);
    assert.equal(login.recordFailure().waitSeconds, 1);
    advance(1);
    assert.equal(login.status().waitSeconds, 0);
    assert.equal(login.status().attemptsLeft, 3);
  }
});

test("new pages share the current cooldown and a successful login resets it", () => {
  const { newPage, advance, memory } = setup();
  const first = newPage();
  first.recordFailure();
  first.recordFailure();
  const second = newPage();
  assert.equal(second.recordFailure().waitSeconds, 5);
  assert.equal(first.status().waitSeconds, 5);
  advance(2000);
  assert.equal(newPage().status().waitSeconds, 3);
  advance(3000);
  first.reset();
  for (let attempt = 0; attempt < 2; attempt++) second.recordFailure();
  assert.equal(second.recordFailure().waitSeconds, 5);
  const [saved] = memory.values();
  assert.deepEqual(Object.keys(JSON.parse(saved)).sort(), ["failures", "round", "until"]);
});

test("the current page can enforce delays if browser storage is unavailable", () => {
  const { newPage } = setup({
    getItem: () => null,
    setItem: () => { throw Error("blocked"); },
  });
  const login = newPage();
  login.recordFailure();
  login.recordFailure();
  assert.equal(login.recordFailure().waitSeconds, 5);
  assert.equal(login.status().waitSeconds, 5);
});
