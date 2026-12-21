"use strict";

const DEFAULT_ENDPOINT = "https://fixiaftyvsrwdaxszina.supabase.co/functions/v1/control-tower-agent-api";
const STORAGE_ORIGIN = "https://fixiaftyvsrwdaxszina.supabase.co";

class ControlTowerApi {
  constructor(token, fetcher) {
    if (typeof token !== "string" || token.length < 20) {
      throw new Error("Token do agente inválido para a Control Tower.");
    }
    this.token = token;
    this.endpoint = DEFAULT_ENDPOINT;
    this.fetcher = fetcher || globalThis.fetch;
    if (typeof this.fetcher !== "function") {
      throw new Error("Fetch indisponível para a conexão com a Control Tower.");
    }
  }

  async call(action, payload, timeoutMs) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs || 15000);
    try {
      const response = await this.fetcher(this.endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-agent-token": this.token
        },
        body: JSON.stringify(Object.assign({ action }, payload || {})),
        signal: controller.signal
      });
      const data = await response.json().catch(() => ({ error: "Resposta inválida da Control Tower." }));
      if (!response.ok) {
        throw new Error(data.error || "Falha ao conectar à Control Tower (HTTP " + response.status + ").");
      }
      return data;
    } finally {
      clearTimeout(timer);
    }
  }

  ping(info) { return this.call("agent_ping", info || {}); }
  poll(payload) { return this.call("agent_poll", payload || {}); }
  heartbeat(payload) { return this.call("agent_heartbeat", payload); }
  prepareUpload(payload) { return this.call("agent_upload_prepare", payload); }
  preparePcfSources(payload) { return this.call("agent_pcf_sources", payload, 30000); }
  preparePcfPrintDocuments(payload) { return this.call("agent_pcf_print_documents", payload, 30000); }
  registerPcfDocuments(payload) { return this.call("agent_pcf_register", payload, 30000); }
  updatePcfDocument(payload) { return this.call("agent_pcf_document_state", payload, 30000); }
  finishPcfGeneration(payload) { return this.call("agent_pcf_generate_finish", payload, 30000); }
  finishPcfJob(payload) { return this.call("agent_pcf_finish", payload, 30000); }
  finishPcfPreview(payload) { return this.call("agent_pcf_preview_finish", payload, 30000); }
  complete(payload) { return this.call("agent_complete", payload, 30000); }
  fail(payload) { return this.call("agent_fail", payload); }
  defer(payload) { return this.call("agent_defer", payload); }

  async downloadSigned(rawUrl) {
    const url = new URL(String(rawUrl || ""), STORAGE_ORIGIN);
    if (url.protocol !== "https:" || url.origin !== STORAGE_ORIGIN ||
        !url.pathname.startsWith("/storage/v1/object/sign/")) {
      throw new Error("URL assinada de download inválida.");
    }
    const response = await this.fetcher(url.toString(), {
      method: "GET",
      signal: AbortSignal.timeout(60000)
    });
    if (!response.ok) {
      const body = await response.text().catch(() => "");
      throw new Error("Download do relatório da Control Tower falhou (HTTP " + response.status + "). " + body.slice(0, 300));
    }
    return Buffer.from(await response.arrayBuffer());
  }

  async uploadSigned(upload, bytes) {
    const rawUrl = String(upload && upload.signed_url || "");
    const url = new URL(rawUrl, STORAGE_ORIGIN);
    if (url.protocol !== "https:" || url.origin !== STORAGE_ORIGIN ||
        !url.pathname.startsWith("/storage/v1/object/upload/sign/")) {
      throw new Error("URL assinada de armazenamento inválida.");
    }
    const response = await this.fetcher(url.toString(), {
      method: "PUT",
      headers: {
        "Content-Type": String(upload.content_type || "application/octet-stream"),
        "x-upsert": "false"
      },
      body: bytes,
      signal: AbortSignal.timeout(60000)
    });
    if (!response.ok) {
      const body = await response.text().catch(() => "");
      throw new Error("Upload do relatório falhou (HTTP " + response.status + "). " + body.slice(0, 300));
    }
    return true;
  }
}

module.exports = { ControlTowerApi, DEFAULT_ENDPOINT, STORAGE_ORIGIN };
