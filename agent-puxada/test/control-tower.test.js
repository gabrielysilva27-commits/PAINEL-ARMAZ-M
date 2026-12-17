"use strict";

const assert = require("node:assert/strict");
const { ControlTowerApi, DEFAULT_ENDPOINT } = require("../lib/control-tower");

async function run() {
  let capturedUrl = "";
  let capturedOptions = null;

  const client = new ControlTowerApi("pa_test_token_for_local_test_000000", async (url, options) => {
    capturedUrl = url;
    capturedOptions = options;
    return {
      ok: true,
      status: 200,
      json: async () => ({
        ok: true,
        node: { id: "node-test", slot_code: "ADM", display_name: "Computador ADM" }
      })
    };
  });

  const response = await client.ping({
    hostname: "PC-TEST",
    agent_version: "3.2.263",
    calibration_ready: true,
    capabilities: ["CONTROL_TOWER_BRIDGE_V1"]
  });

  assert.equal(capturedUrl, DEFAULT_ENDPOINT);
  assert.equal(capturedOptions.method, "POST");
  assert.equal(capturedOptions.headers["x-agent-token"], "pa_test_token_for_local_test_000000");
  assert.equal(JSON.parse(capturedOptions.body).action, "agent_ping");
  assert.equal(response.ok, true);
  assert.equal(response.node.slot_code, "ADM");

  const failingClient = new ControlTowerApi("pa_test_token_for_local_test_000000", async () => ({
    ok: false,
    status: 401,
    json: async () => ({ error: "Agente não autorizado." })
  }));
  await assert.rejects(() => failingClient.ping({}), /Agente não autorizado/);

  console.log("Ponte de presença da Control Tower: OK");
}

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
