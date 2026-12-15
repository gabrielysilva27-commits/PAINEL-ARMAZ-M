"use strict";

const BASE_RETRY_MS = 5 * 60 * 1000;
const MAX_RETRY_MS = 60 * 60 * 1000;

function retryDelayMs(failureCount) {
  const count = Number.isFinite(Number(failureCount))
    ? Math.max(1, Math.floor(Number(failureCount)))
    : 1;
  return Math.min(MAX_RETRY_MS, BASE_RETRY_MS * Math.pow(2, Math.min(count - 1, 20)));
}

module.exports = { retryDelayMs };
