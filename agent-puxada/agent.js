const fs = require("fs");
const os = require("os");
const path = require("path");

const { AgentApi } = require("./lib/api");
const { loadAgentToken } = require("./lib/secrets");
const { parse020501 } = require("./lib/csv020501");
const { parse031120 } = require("./lib/pull031120");
const oorSync = require("./lib/oor-sync");
const efdSync = require("./lib/efd-sync");
const outlookSegmentations = require("./lib/outlook-segmentations");
const abcSync = require("./lib/abc-sync");
const ocpSync = require("./lib/ocp-sync");
const promax = require("./lib/promax");
const existingEdge = require("./lib/existing-edge");
const updater = require("./lib/update");
const inventoryCounts = require("./lib/inventory-counts");
const inventoryCountDiagnostics = require("./lib/inventory-counts-diagnostics");

const ROOT = __dirname;
const VERSION = require("./package.json").version;
// 3.2.102: reforça ativação do Edge com retries; pacote completo adiciona Parar/Reiniciar no launcher.\n// 3.2.102 final build: pacote consolidado após todas as alterações.\n// 3.2.103: 03.11.20 considera somente carretas oficiais 225,229,231,246,264,271,289,298,312.\n// 3.2.103 final build: pacote consolidado com filtro oficial de carretas.
const CONFIG_PATH = path.join(ROOT, "config.json");
const EXAMPLE_PATH = path.join(ROOT, "config.example.json");
const LOG_DIR = path.join(ROOT, "logs");

fs.mkdirSync(LOG_DIR, { recursive: true });

function log(message, isError) {
  const line = "[" + new Date().toISOString() + "] " + message;
  if (isError) console.error(line);
  else console.log(line);
  fs.appendFileSync(path.join(LOG_DIR, "agent.log"), line + "\n");
}

function sleep(ms) {
  return new Promise(function (resolve) { setTimeout(resolve, ms); });
}



const backfill031120=require('./lib/backfill031120');
const IDLE_REQUIRED_MS = 30000;

function loadConfig() {
  if (!fs.existsSync(CONFIG_PATH)) {
    fs.copyFileSync(EXAMPLE_PATH, CONFIG_PATH);
    log("config.json criado. Promax aguardando calibracao no computador da empresa.");
  }
  return JSON.parse(fs.readFileSync(CONFIG_PATH, "utf8"));
}

async function main() {
  const config = loadConfig();
  let lastReadinessError = null;
  let lastEdgeProbe = "";
  let inventoryCountRuntimeStatus = "waiting";
  let inventoryCountRuntimeError = "";
  let inventoryCountRuntimeProbe = null;

  if (process.argv.indexOf("--calibrate") >= 0) {
    const token = loadAgentToken(ROOT);
    const api = new AgentApi(config.apiUrl, token);
    try {
      log("Abrir Promax: usando o Microsoft Edge normal.");
      await promax.openCalibrationBrowser(config, ROOT);
      log("Abrir Promax: URL enviada para o Edge normal.");
      await api.updateState({
        agent_version: VERSION,
        updater_version: updater.UPDATER_VERSION,
        capabilities: ["EDGE_NORMAL_STATUS_" + promax.normalEdgeStatus(),"020501_SYNC","03023601_OCP_SYNC","ABC_MONTHLY_030519","PROMAX_NORMAL_EDGE_ONLY","PROMAX_DIRECT_CONTROL_PROBE","PROMAX_CALIBRATION_LOCK","PROMAX_DYNAMIC_DRIVER_PORT","PROMAX_DRIVER_BOOT_DIAGNOSTICS","PROMAX_CLASSIFICATION_DEPOT","PROMAX_SESSION_REUSE","PROMAX_CSV_HEADER_DETECT","PROMAX_CSV_LEGACY_DOM","PROMAX_CSV_NATIVE_CLICK","PROMAX_CSV_CONFIGURED_DOWNLOAD_DIRS","PROMAX_CSV_TRUSTED_KEY","PROMAX_CSV_AUTHENTICATED_CAPTURE","PROMAX_EXCEL_COM_CAPTURE","AUTO_UPDATE_V2","RELEASE_SHA256","UPDATE_ROLLBACK","FUTURE_JOBS_V1","OOR_020502_AUTO","INVENTORY_COUNTS_021101"],
        update_status: "current",
        update_target_version: VERSION
      }).catch(function(){});
    } catch (e) {
      const message = e && e.message ? e.message : String(e);
      log("Abrir Promax falhou: " + message, true);
      await api.updateState({
        agent_version: VERSION,
        updater_version: updater.UPDATER_VERSION,
        capabilities: ["EDGE_NORMAL_STATUS_" + promax.normalEdgeStatus(),"020501_SYNC","03023601_OCP_SYNC","ABC_MONTHLY_030519","PROMAX_NORMAL_EDGE_ONLY","PROMAX_DIRECT_CONTROL_PROBE","PROMAX_CALIBRATION_LOCK","PROMAX_DYNAMIC_DRIVER_PORT","PROMAX_DRIVER_BOOT_DIAGNOSTICS","PROMAX_CLASSIFICATION_DEPOT","PROMAX_SESSION_REUSE","PROMAX_CSV_HEADER_DETECT","PROMAX_CSV_LEGACY_DOM","PROMAX_CSV_NATIVE_CLICK","PROMAX_CSV_CONFIGURED_DOWNLOAD_DIRS","PROMAX_CSV_TRUSTED_KEY","PROMAX_CSV_AUTHENTICATED_CAPTURE","PROMAX_EXCEL_COM_CAPTURE","AUTO_UPDATE_V2","RELEASE_SHA256","UPDATE_ROLLBACK","FUTURE_JOBS_V1","OOR_020502_AUTO","INVENTORY_COUNTS_021101"],
        update_status: "failed",
        update_target_version: VERSION,
        update_error: "Abrir Promax: " + message
      }).catch(function(){});
      process.exitCode = 2;
    }
    return;
  }

  const token = loadAgentToken(ROOT);
  const api = new AgentApi(config.apiUrl, token);

  async function info() {
    const calibrationReady = await promax.isConfigured(config, ROOT);
    // Never run the full synchronous UIA/MSAA scan during a heartbeat.
    // The report action performs targeted discovery only when a run is requested.
    const edgeAvailable = existingEdge.available();
    const desktopUnlocked = existingEdge.desktopUnlocked();
    const idleMs = existingEdge.idleMilliseconds();
    const edgeProbeStatus = edgeAvailable
      ? "Ponte nativa do Edge disponível; varredura detalhada sob demanda."
      : "Ponte nativa do Edge indisponível neste computador.";
    if (edgeProbeStatus !== lastEdgeProbe) {
      log("Verificação Edge: " + edgeProbeStatus);
      lastEdgeProbe = edgeProbeStatus;
    }
    const readinessError = calibrationReady ? "" : promax.readinessError();
    if (readinessError !== lastReadinessError) {
      if (readinessError) log("Promax aguardando: " + readinessError);
      else log("Sessão do Promax reconhecida e pronta.");
      lastReadinessError = readinessError;
    }
    return {
      hostname: os.hostname(),
      agent_version: VERSION,
      updater_version: updater.UPDATER_VERSION,
      capabilities: ["EDGE_NORMAL_STATUS_" + promax.normalEdgeStatus(),"020501_SYNC","03023601_OCP_SYNC","ABC_MONTHLY_030519","PROMAX_NORMAL_EDGE_ONLY","PROMAX_DIRECT_CONTROL_PROBE","PROMAX_CALIBRATION_LOCK","PROMAX_DYNAMIC_DRIVER_PORT","PROMAX_DRIVER_BOOT_DIAGNOSTICS","PROMAX_CLASSIFICATION_DEPOT","PROMAX_SESSION_REUSE","PROMAX_CSV_HEADER_DETECT","PROMAX_CSV_LEGACY_DOM","PROMAX_CSV_NATIVE_CLICK","PROMAX_CSV_CONFIGURED_DOWNLOAD_DIRS","PROMAX_CSV_TRUSTED_KEY","PROMAX_CSV_AUTHENTICATED_CAPTURE","PROMAX_EXCEL_COM_CAPTURE","AUTO_UPDATE_V2","RELEASE_SHA256","UPDATE_ROLLBACK","FUTURE_JOBS_V1","OOR_020502_AUTO","INVENTORY_COUNTS_021101","USER_IDLE_GATE","INVENTORY_COUNT_STATUS_" + String(inventoryCountRuntimeStatus).toUpperCase().replace(/[^A-Z0-9_]/g, "_"), "INVENTORY_COUNT_ERROR_" + (inventoryCountRuntimeError || "NONE"), edgeAvailable ? "EDGE_NATIVE_AVAILABLE" : "EDGE_PROBE_UNAVAILABLE", desktopUnlocked ? "EDGE_DESKTOP_UNLOCKED" : "EDGE_DESKTOP_LOCKED", idleMs===null ? "EDGE_IDLE_UNKNOWN" : (idleMs < IDLE_REQUIRED_MS ? "EDGE_IDLE_LT_30S" : "EDGE_IDLE_GTE_30S"), ...(inventoryCountRuntimeProbe ? [
        "EDGE_PROBE_COUNT_WINDOWS_" + inventoryCountRuntimeProbe.count021101Windows,
        "EDGE_PROBE_ACTIVE_PROMAX_" + inventoryCountRuntimeProbe.countActivePromaxWindows,
        "EDGE_PROBE_AREA_LABELS_" + inventoryCountRuntimeProbe.countAreaLabels,
        "EDGE_PROBE_DEPOSIT_LABELS_" + inventoryCountRuntimeProbe.countDepositLabels,
        "EDGE_PROBE_WAREHOUSE_LABELS_" + inventoryCountRuntimeProbe.countWarehouseLabels,
        "EDGE_PROBE_COUNT_LABELS_" + inventoryCountRuntimeProbe.countCountLabels,
        "EDGE_PROBE_WINDOWS_" + inventoryCountRuntimeProbe.windows.map(x=>x.split(":")[0]).join("_")
      ] : []), config.inventoryCounts && config.inventoryCounts.enabled === false ? "INVENTORY_COUNTS_CONFIG_DISABLED" : "INVENTORY_COUNTS_CONFIG_ENABLED"],
      calibration_ready: calibrationReady,
      readiness_error: readinessError
    };
  }

  let lastUpdateCheck = 0;
  const updateRecord = path.resolve(ROOT, "..", "data", "last-update.json");
  if (fs.existsSync(updateRecord)) {
    try {
      const result = JSON.parse(fs.readFileSync(updateRecord, "utf8"));
      if (result.status === "failed") {
        await api.updateState({ ...await info(), update_status: "failed", update_target_version: result.version, update_error: result.error }).catch(function(){});
      } else if (result.version === VERSION && !result.reported) {
        await api.updateState({ ...await info(), update_status: "updated", update_target_version: VERSION });
        fs.writeFileSync(updateRecord, JSON.stringify({ ...result, reported: true }, null, 2));
      }
    } catch (e) { log("Estado da atualização: " + e.message, true); }
  }
  async function maybeUpdate(force) {
    if (!force && Date.now() - lastUpdateCheck < 2 * 60 * 1000) return false;
    lastUpdateCheck = Date.now();
    try {
      return await updater.checkForUpdate(api, await info(), path.resolve(ROOT, ".."), log);
    } catch (e) {
      const message = e && e.message ? e.message : String(e);
      log("Falha ao verificar atualização: " + message, true);
      await api.updateState({ ...await info(), update_status: "failed", update_error: message }).catch(function(){});
      return false;
    }
  }

  let lastOorCheck = 0;
  let oorCompletedDate = null;
  async function maybeSyncOor(force) {
    const today = oorSync.localDateIso();
    if (oorCompletedDate && oorCompletedDate !== today) oorCompletedDate = null;
    if (!force && oorCompletedDate === today) return;
    if (!force && Date.now() - lastOorCheck < 5 * 60 * 1000) return;
    lastOorCheck = Date.now();
    try {
      const result = await oorSync.sync(api, path.resolve(ROOT, ".."), log);
      if (result && result.completed_today) {
        oorCompletedDate = today;
        if (result.imported > 0) log("OOR automático do dia concluído. Nova busca somente no próximo dia.");
      }
    } catch (e) {
      const message = e && e.message ? e.message : String(e);
      log("Falha no OOR automático: " + message, true);
      await api.oorScanState({ status: "error", error: message }).catch(function(){});
    }
  }

  let last031120Check = 0;
  let last031120Run = 0;
  let lastInventoryCountsCheck = 0;
  async function maybeSyncInventoryCounts(force) {
    if (!force && Date.now() - lastInventoryCountsCheck < 5 * 60 * 1000) return;
    lastInventoryCountsCheck = Date.now();
    inventoryCountRuntimeStatus = "checking";
    inventoryCountRuntimeError = "";
    inventoryCountRuntimeProbe = null;
    try {
      if (force) {
        inventoryCountRuntimeProbe = existingEdge.probe();
        log("02.11.01 diagnóstico pré-execução: " + JSON.stringify({
          countWindows:inventoryCountRuntimeProbe.count021101Windows,
          activePromax:inventoryCountRuntimeProbe.countActivePromaxWindows,
          warehouseLabels:inventoryCountRuntimeProbe.countWarehouseLabels,
          depositLabels:inventoryCountRuntimeProbe.countDepositLabels,
          areaLabels:inventoryCountRuntimeProbe.countAreaLabels,
          countLabels:inventoryCountRuntimeProbe.countCountLabels,
          windows:inventoryCountRuntimeProbe.windows.map(x=>x.split(":")[0])
        }));
      }
      const result = await inventoryCounts.syncDaily({config:config,promax:promax,existingEdge:existingEdge,root:ROOT,log:log,force:!!force});
      inventoryCountRuntimeStatus = result && result.status ? String(result.status) : "unknown";
      inventoryCountRuntimeError = "";
      if (result && result.status === "saved") log("Conciliação 02.11.01 concluída para o depósito 6.");
      else if (result && result.status === "already-saved") log("Conciliação 02.11.01: CSV e PDF do dia já existem; nenhuma sobrescrita necessária.");
    } catch (error) {
      const message = error && error.message ? error.message : String(error);
      inventoryCountRuntimeStatus = "error";
      inventoryCountRuntimeError = inventoryCountDiagnostics.inventoryCountErrorCode(message);
      log("Falha na conciliação diária 02.11.01 [" + inventoryCountRuntimeError + "]: " + message, true);
    }
  }


  async function maybeSync031120(force) {
    if (!force && Date.now() - last031120Check < 60 * 1000) return;
    last031120Check = Date.now();
    let task = null;
    try {
      const state = await api.pull031120Status();
      task = state && state.pull031120;
      if (!task || !task.enabled || task.complete || !task.date_from) return;
      if (!force && !task.force_run && Date.now()-last031120Run<60*60*1000) return;
      if (!task.force_run) {
        const unlocked = existingEdge.desktopUnlocked();
        const idle = existingEdge.idleMilliseconds();
        if (!unlocked || idle === null || idle < IDLE_REQUIRED_MS) {
          log("Recebimento 03.11.20 aguardando 30 segundos sem uso do computador.");
          return;
        }
      } else {
        log("Recebimento 03.11.20: FORCE_RUN ativo; ignorando gate de inatividade para este teste.");
      }
      last031120Run=Date.now();
      const coverage=await backfill031120.run({api,promax,config,root:ROOT,parse:parse031120,log,task});
      log("03.11.20 concluído: "+coverage.months.length+" mês(es) com registros; "+coverage.unavailable.length+" mês(es) a verificar.");
    } catch (e) {
      last031120Run = Date.now(); // automatic retries follow the hourly report cadence
      const message = e && e.message ? e.message : String(e);
      await api.pull031120State({
        status:"error",stage:"failed",date_from:task&&task.date_from||null,date_to:task&&task.date_to||null,error:message
      }).catch(function(){});
      log("Falha na atualização automática 03.11.20: " + message, true);
    }
  }

  if (process.argv.indexOf("--check") >= 0) {
    // Update health checks validate the agent and API. Browser readiness is
    // evaluated by the normal polling loop and must not block installation.
    await api.updateState({hostname:os.hostname(),agent_version:VERSION,
      updater_version:updater.UPDATER_VERSION,update_status:"current",update_target_version:VERSION});
    log("Conexao com o Painel Armazem OK.");
    return;
  }

  if (await maybeUpdate(true)) return;

  log("Agente Logística iniciado em " + os.hostname() + ".");
  outlookSegmentations.kick(api,log);
  await efdSync.sync(api,log).catch(e=>log("EFD: "+e.message,true));
  await maybeSync031120(true);
  let stopping = false;
  let lastBackgroundPing = 0;
  process.on("SIGINT", function () { stopping = true; });
  process.on("SIGTERM", function () { stopping = true; });

  while (!stopping) {
    let job = null;
    try {
      if (Date.now()-lastBackgroundPing>=30000) {
        lastBackgroundPing=Date.now();
        const pingResult = await api.ping(await info()).catch(e=>{log("Estado do agente: "+e.message,true);return null;});
        if (pingResult && pingResult.node && pingResult.node.inventory_count_force_requested && existingEdge.desktopUnlocked()) {
          log("02.11.01: comando remoto de execução forçada recebido; sessão desbloqueada, iniciando agora.");
          await maybeSyncInventoryCounts(true);
          log("02.11.01: resultado da execução forçada = " + inventoryCountRuntimeStatus +
            (inventoryCountRuntimeError ? " · " + inventoryCountRuntimeError : "") + ".");
          await api.inventoryCountForceAck().catch(e=>log("Falha ao confirmar consumo do comando 02.11.01: "+e.message,true));
          await api.ping(await info()).catch(e=>log("Falha ao publicar resultado imediato da 02.11.01: "+e.message,true));
        }
      }
      if (await maybeUpdate(false)) return;
      outlookSegmentations.kick(api,log);
      await efdSync.sync(api,log).catch(e=>log("EFD: "+e.message,true));
      await abcSync.sync(api,promax,config,ROOT,log);
      await maybeSync031120(false);
      await maybeSyncOor(false);
      await ocpSync.sync(api,promax,config,ROOT,log);
      // Keep the scheduler alive while the operator is using the computer.
      // Only browser interaction waits for an idle, unlocked desktop.
      const desktopUnlocked = existingEdge.desktopUnlocked();
      const desktopIdleMs = existingEdge.idleMilliseconds();
      if (!desktopUnlocked) {
        if (!["saved","already-saved","error","another-computer-running","promax-not-ready","disabled","desktop-locked","desktop-active"].includes(inventoryCountRuntimeStatus)) {
          inventoryCountRuntimeStatus = "desktop-locked";
          inventoryCountRuntimeError = "";
        }
        await sleep(5000);
        continue;
      }
      if (desktopIdleMs === null || desktopIdleMs < IDLE_REQUIRED_MS) {
        if (!["saved","already-saved","error","another-computer-running","promax-not-ready","disabled","desktop-locked","desktop-active"].includes(inventoryCountRuntimeStatus)) {
          inventoryCountRuntimeStatus = "desktop-active";
          inventoryCountRuntimeError = "";
        }
        await sleep(5000);
        continue;
      }
      await maybeSyncInventoryCounts(false);
      const response = await api.poll(await info());
      job = response.job;

      if (!job) {
        await sleep(Math.max(15, Number(config.pollIntervalSeconds || 30)) * 1000);
        continue;
      }

      // The desktop was already idle before claiming the job. Recheck once to
      // cover the race where the operator resumes input between poll() and export.
      // Never wait here: a claimed job must not monopolize the main scheduler.
      const stillQuiet = existingEdge.desktopUnlocked() &&
        (existingEdge.idleMilliseconds() ?? 0) >= IDLE_REQUIRED_MS;
      if (!stillQuiet) {
        await api.defer({request_id:job.request_id,run_id:job.run_id,reason:"desktop-active-before-export"});
        log("Sincronizacao " + job.request_id + " devolvida à fila: o computador voltou a ser usado.");
        job = null;
        await sleep(1000);
        continue;
      }

      log("Sincronizacao " + job.request_id + ": 020501 de " + job.date_from + " a " + job.date_to +
        (job.worker ? " · executando por " + job.worker.display_name + "." : "."));

      let heartbeatTimer = null;
      const heartbeatPayload = { request_id: job.request_id, run_id: job.run_id };
      heartbeatTimer = setInterval(function () {
        api.heartbeat(heartbeatPayload).catch(function (hbErr) {
          log("Heartbeat da sincronizacao falhou: " + (hbErr && hbErr.message ? hbErr.message : String(hbErr)), true);
        });
      }, 60000);

      try {
        const csvPath = await promax.export020501(job, config, ROOT, parse020501);
        log("CSV exportado: " + csvPath);

        const parsed = parse020501(csvPath);
        log("CSV processado: " + parsed.raw_rows + " linhas, " + parsed.aggregated_rows + " combinacoes NF/produto.");

        const done = await api.complete({
          request_id: job.request_id,
          run_id: job.run_id,
          date_from: job.date_from,
          date_to: job.date_to,
          source_file: path.basename(csvPath),
          raw_rows: parsed.raw_rows,
          rows: parsed.rows
        });

        log("Sincronizacao concluida. " +
          done.result.documents + " NF(s), " +
          done.result.aggregated_rows + " combinacoes NF/produto e " +
          done.result.compared_receipts + " recebimento(s) cruzado(s).");
      } finally {
        if (heartbeatTimer) clearInterval(heartbeatTimer);
      }
    } catch (err) {
      const message = err && err.message ? err.message : String(err);
      log(message, true);

      if (job) {
        try {
          await api.fail({ request_id: job.request_id, run_id: job.run_id, error: message });
        } catch (apiErr) {
          log("Falha ao registrar erro no Painel: " + (apiErr && apiErr.message ? apiErr.message : String(apiErr)), true);
        }
      }

      await sleep(30000);
    }
  }

  log("Agente Logística encerrado.");
}

main().catch(function (err) {
  log(err && err.stack ? err.stack : String(err), true);
  process.exitCode = 1;
});

// 3.2.104: inclui a carreta histórica 225 no cálculo do 03.11.20 e amplia a faixa consultada para 225–312.

// 3.2.104 final build: pacote consolidado com a carreta histórica 225.
