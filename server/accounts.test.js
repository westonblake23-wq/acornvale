import assert from "node:assert/strict";
import test from "node:test";
import { generateTempPassword, hashPassword, postgresSsl, TEMP_PASSWORD_ALPHABET, verifyPassword } from "./accounts.js";

test("passwords verify only with the matching secret", () => {
  const account = hashPassword("grove-123");
  assert.equal(verifyPassword(account, "grove-123"), true);
  assert.equal(verifyPassword(account, "grove-124"), false);
  assert.notEqual(account.passHash, "grove-123");
});

test("temp passwords are 12 readable characters and still hash", () => {
  const seen = new Set();
  for (let i = 0; i < 40; i += 1) {
    const password = generateTempPassword();
    assert.equal(password.length, 12);
    assert.match(password, /^[23456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz]{12}$/);
    for (const ch of password) assert.equal(TEMP_PASSWORD_ALPHABET.includes(ch), true);
    seen.add(password);
    const account = hashPassword(password);
    assert.equal(verifyPassword(account, password), true);
    assert.equal(account.passHash.includes(password), false);
  }
  assert.ok(seen.size > 1);
});

test("postgres SSL stays off for local and private hosts", () => {
  assert.equal(postgresSsl("postgres://acorn:secret@localhost:5432/acorn"), false);
  assert.equal(postgresSsl("postgres://acorn:secret@127.0.0.1/acorn"), false);
  assert.equal(postgresSsl("postgres://acorn:secret@dpg-abc-a/acorn"), false);
  assert.equal(postgresSsl("postgres://acorn:secret@dpg-abc-a.internal/acorn"), false);
  assert.deepEqual(postgresSsl("postgres://acorn:secret@dpg-abc.oregon-postgres.render.com/acorn"), {
    rejectUnauthorized: false,
  });
});
