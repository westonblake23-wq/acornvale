import assert from "node:assert/strict";
import test from "node:test";
import { hashPassword, postgresSsl, verifyPassword } from "./accounts.js";

test("passwords verify only with the matching secret", () => {
  const account = hashPassword("grove-123");
  assert.equal(verifyPassword(account, "grove-123"), true);
  assert.equal(verifyPassword(account, "grove-124"), false);
  assert.notEqual(account.passHash, "grove-123");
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
