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
          ? { path: "agent-jobs/job-1/file.pdf", signed_url: "https://fixiaftyvsrwdaxszina.supabase.co/storage/v1/object/upload/sign/torre-logistica/file.pdf?token=test", content_type: "application/pdf" }
          : action === "agent_pcf_sources"
            ? { sources: {
                vales: { signed_url: "https://fixiaftyvsrwdaxszina.supabase.co/storage/v1/object/sign/torre-logistica/vales.csv?token=test" },
                team: { signed_url: "https://fixiaftyvsrwdaxszina.supabase.co/storage/v1/object/sign/torre-logistica/team.csv?token=test" },
                prestacao: { signed_url: "https://fixiaftyvsrwdaxszina.supabase.co/storage/v1/object/sign/torre-logistica/prestacao.csv?token=test" }
              } }
            : action === "agent_pcf_print_documents"
              ? { documents: [{ id: "doc-1", file_name: "PCF_531058_2110.pdf", signed_url: "https://fixiaftyvsrwdaxszina.supabase.co/storage/v1/object/sign/torre-logistica/doc.pdf?token=test" }] }
            : action === "agent_pcf_generate_finish"
              ? { ok: true, output: { stage: "ready-for-operator-print" } }
              : action === "agent_pcf_preview_finish"
                ? { ok: true, output: { stage: "print-preview-opened" } }
            : action === "agent_pcf_register"
              ? { documents: [{ id: "doc-1", file_name: "PCF_531058_2110.pdf" }] }
              : { ok: true, node: { id: "node-test", slot_code: "ADM" } };
      return { ok: true, status: 200, json: async () => data };
    }
    if (url.startsWith("https://fixiaftyvsrwdaxszina.supabase.co/storage/v1/object/upload/sign/")) {
      assert.equal(options.method, "PUT");
      return { ok: true, status: 200, text: async () => "" };
    }
    assert.equal(url.startsWith("https://fixiaftyvsrwdaxszina.supabase.co/storage/v1/object/sign/"), true);
    assert.equal(options.method, "GET");
    return { ok: true, status: 200, arrayBuffer: async () => Buffer.from("source bytes") };
  });

  const ping = await client.ping({ hostname: "PC-TEST", capabilities: ["VALES_REPORT_030526"] });
  assert.equal(ping.node.slot_code, "ADM");
  const task = await client.poll({ desktop_ready: false });
  assert.equal(task.job.id, "job-1");
  await client.heartbeat({ job_id: "job-1", progress: { stage: "running" } });
  const signed = await client.prepareUpload({ job_id: "job-1", file_name: "PCF.pdf", content_type: "application/pdf" });
  await client.uploadSigned(signed, Buffer.from("%PDF-1.4", "utf8"));
  const sources = await client.preparePcfSources({ job_id: "job-1" });
  const downloaded = await client.downloadSigned(sources.sources.vales.signed_url);
  assert.equal(downloaded.toString("utf8"), "source bytes");
  const registered = await client.registerPcfDocuments({ job_id: "job-1", documents: [] });
  assert.equal(registered.documents[0].id, "doc-1");
  const printQueue = await client.preparePcfPrintDocuments({ job_id: "job-1" });
  assert.equal(printQueue.documents[0].id, "doc-1");
  const pdf = await client.downloadSigned(printQueue.documents[0].signed_url);
  assert.equal(pdf.toString("utf8"), "source bytes");
  await client.updatePcfDocument({ job_id: "job-1", document_id: "doc-1", status: "printing" });
  const generatedFinish = await client.finishPcfGeneration({ job_id: "job-1", output: {} });
  assert.equal(generatedFinish.output.stage, "ready-for-operator-print");
  const previewFinish = await client.finishPcfPreview({ job_id: "job-1", output: { page_count: 4 } });
  assert.equal(previewFinish.output.stage, "print-preview-opened");
  await client.finishPcfJob({ job_id: "job-1", printer: "Printer 1", output: {} });
  await client.complete({ job_id: "job-1", files: [] });
  await client.defer({ job_id: "job-1", reason: "teste" });
  await client.fail({ job_id: "job-1", error: "teste" });

  assert.equal(requests[0].url, DEFAULT_ENDPOINT);
  assert.equal(requests[0].options.headers["x-agent-token"], "pa_test_token_for_local_test_000000");
  assert.equal(JSON.parse(requests[1].options.body).action, "agent_poll");
  assert.equal(JSON.parse(requests[1].options.body).desktop_ready, false);
  assert.equal(JSON.parse(requests[2].options.body).action, "agent_heartbeat");
  assert.equal(requests[3].options.headers["x-agent-token"], "pa_test_token_for_local_test_000000");
  assert.equal(requests.filter(x => x.url === DEFAULT_ENDPOINT).length, 14);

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
    () => badUrlClient.uploadSigned({ signed_url: "https://example.com/file", content_type: "application/pdf" }, Buffer.from("x")),
    /URL assinada/
  );
  await assert.rejects(() => badUrlClient.downloadSigned("https://example.com/file"), /URL assinada/);

  console.log("Ponte de presença, fila e upload da Control Tower: OK");
}

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
