"use strict";

const assert = require("node:assert/strict");
const { retryDelayMs } = require("../lib/inventory-counts-retry");

const minute = 60 * 1000;
assert.deepEqual(
  [1, 2, 3, 4, 5, 6, 7].map(retryDelayMs),
  [5, 10, 20, 40, 60, 60, 60].map(value => value * minute)
);
assert.equal(retryDelayMs(0), 5 * minute);
assert.equal(retryDelayMs(-4), 5 * minute);
assert.equal(retryDelayMs("invalid"), 5 * minute);

console.log("inventory-counts-retry: exponential backoff capped at 60 minutes OK");
