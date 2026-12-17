"use strict";

const assert = require("node:assert/strict");
const { ControlTowerApi, DEFAULT_ENDPOINT } = require("../lib/control-tower");

async function run() {
  const requests = [];
  const client = new ControlTowerApi("pa_test_token_for_local_test_000000", async (url, options) => {
    requests.push({ url, options });
    if (url === DEFAULT_ENDPOINT) {
      const action = JSON.parse(options.body).action;
      const data = action === "agent_poll"
        ? { job: { id: "job-1", job_type: "vale-splitting", status: "running" } }
        : action === "agent_upload_prepare"
          ? { path: "agent-jobs/job-1/file.csv", signed_url: "https://fixiaftyvsrwdaxszina.supabase.co/storage/v1/object/upload/sign/torre-logistica/file.csv?token=test", content_type: "text/csv" }
          : { ok: true, node: { id: "node-test", slot_code: "ADM" } };
      return { ok: true, status: 200, json: async () => data };
    }
    assert.equal(url.startsWith("https://fixiaftyvsrwdaxszina.supabase.co/storage/v1/object/upload/sign/"), true);
    assert.equal(options.method, "PUT");
    return { ok: true, status: 200, text: async () => "" };
  });

  const ping = await client.ping({ hostname: "PC-TEST", capabilities: ["VALES_REPORT_030526"] });
  assert.equal(ping.node.slot_code, "ADM");
  const task = await client.poll();
  assert.equal(task.job.id, "job-1");
  await client.heartbeat({ job_id: "job-1", progress: { stage: "running" } });
  const signed = await client.prepareUpload({ job_id: "job-1", file_name: "vales.csv", content_type: "text/csv" });
  await client.uploadSigned(signed, Buffer.from("coluna;valor\nvale;1", "utf8"));
  await client.complete({ job_id: "job-1", files: [] });
  await client.defer({ job_id: "job-1", reason: "teste" });
  await client.fail({ job_id: "job-1", error: "teste" });

  assert.equal(requests[0].url, DEFAULT_ENDPOINT);
  assert.equal(requests[0].options.headers["x-agent-token"], "pa_test_token_for_local_test_000000");
  assert.equal(JSON.parse(requests[1].options.body).action, "agent_poll");
  assert.equal(JSON.parse(requests[2].options.body).action, "agent_heartbeat");
  assert.equal(requests[3].options.headers["x-agent-token"], "pa_test_token_for_local_test_000000");
  assert.equal(requests.filter(x => x.url === DEFAULT_ENDPOINT).length, 7);

  const failingClient = new ControlTowerApi("pa_test_token_for_local_test_000000", async () => ({
    ok: false,
    status: 401,
    json: async () => ({ error: "Agente não autorizado." })
  }));
  await assert.rejects(() => failingClient.ping({}), /Agente não autorizado/);

  const badUrlClient = new ControlTowerApi("pa_test_token_for_local_test_000000", async () => ({
    ok: true, status: 200, json: async () => ({})
  }));
  await assert.rejects(
    () => badUrlClient.uploadSigned({ signed_url: "https://example.com/file", content_type: "text/csv" }, Buffer.from("x")),
    /URL assinada/
  );

  console.log("Ponte de presença, fila e upload da Control Tower: OK");
}

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
