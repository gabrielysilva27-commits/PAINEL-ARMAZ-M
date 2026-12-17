"use strict";

const DEFAULT_ENDPOINT = "https://fixiaftyvsrwdaxszina.supabase.co/functions/v1/control-tower-agent-api";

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

  async call(action, payload) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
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

  ping(info) {
    return this.call("agent_ping", info || {});
  }
}

module.exports = { ControlTowerApi, DEFAULT_ENDPOINT };
