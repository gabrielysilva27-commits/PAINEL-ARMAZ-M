const fs = require("fs");
const os = require("os");
const path = require("path");

const { AgentApi } = require("./lib/api");
const { ControlTowerApi } = require("./lib/control-tower");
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
const desktopGate = require("./lib/desktop-gate");
const updater = require("./lib/update");
const inventoryCounts = require("./lib/inventory-counts");
const inventoryCountDiagnostics = require("./lib/inventory-counts-diagnostics");
const inventoryCountRetry = require("./lib/inventory-counts-retry");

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

  if (process.argv.indexOf("--calibrate") >= 0) {
    const token = loadAgentToken(ROOT);
    const api = new AgentApi(config.apiUrl, token);
  const controlTowerApi = new ControlTowerApi(token);
    try {
      log("Abrir Promax: usando o Microsoft Edge normal.");
      await promax.openCalibrationBrowser(config, ROOT);
      log("Abrir Promax: URL enviada para o Edge normal.");
      await api.updateState({
        agent_version: VERSION,
        updater_version: updater.UPDATER_VERSION,
        capabilities: ["CONTROL_TOWER_BRIDGE_V1","EDGE_NORMAL_STATUS_" + promax.normalEdgeStatus(),"020501_SYNC","03023601_OCP_SYNC","ABC_MONTHLY_030519","PROMAX_NORMAL_EDGE_ONLY","PROMAX_DIRECT_CONTROL_PROBE","PROMAX_CALIBRATION_LOCK","PROMAX_DYNAMIC_DRIVER_PORT","PROMAX_DRIVER_BOOT_DIAGNOSTICS","PROMAX_CLASSIFICATION_DEPOT","PROMAX_SESSION_REUSE","PROMAX_CSV_HEADER_DETECT","PROMAX_CSV_LEGACY_DOM","PROMAX_CSV_NATIVE_CLICK","PROMAX_CSV_CONFIGURED_DOWNLOAD_DIRS","PROMAX_CSV_TRUSTED_KEY","PROMAX_CSV_AUTHENTICATED_CAPTURE","PROMAX_EXCEL_COM_CAPTURE","AUTO_UPDATE_V2","RELEASE_SHA256","UPDATE_ROLLBACK","FUTURE_JOBS_V1","OOR_020502_AUTO","INVENTORY_COUNTS_021101"],
        update_status: "current",
        update_target_version: VERSION
      }).catch(function(){});
    } catch (e) {
      const message = e && e.message ? e.message : String(e);
      log("Abrir Promax falhou: " + message, true);
      await api.updateState({
        agent_version: VERSION,
        updater_version: updater.UPDATER_VERSION,
        capabilities: ["CONTROL_TOWER_BRIDGE_V1","VALES_REPORT_030526","EDGE_NORMAL_STATUS_" + promax.normalEdgeStatus(),"020501_SYNC","03023601_OCP_SYNC","ABC_MONTHLY_030519","PROMAX_NORMAL_EDGE_ONLY","PROMAX_DIRECT_CONTROL_PROBE","PROMAX_CALIBRATION_LOCK","PROMAX_DYNAMIC_DRIVER_PORT","PROMAX_DRIVER_BOOT_DIAGNOSTICS","PROMAX_CLASSIFICATION_DEPOT","PROMAX_SESSION_REUSE","PROMAX_CSV_HEADER_DETECT","PROMAX_CSV_LEGACY_DOM","PROMAX_CSV_NATIVE_CLICK","PROMAX_CSV_CONFIGURED_DOWNLOAD_DIRS","PROMAX_CSV_TRUSTED_KEY","PROMAX_CSV_AUTHENTICATED_CAPTURE","PROMAX_EXCEL_COM_CAPTURE","AUTO_UPDATE_V2","RELEASE_SHA256","UPDATE_ROLLBACK","FUTURE_JOBS_V1","OOR_020502_AUTO","INVENTORY_COUNTS_021101"],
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
  const controlTowerApi = new ControlTowerApi(token);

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
      capabilities: ["EDGE_NORMAL_STATUS_" + promax.normalEdgeStatus(),"020501_SYNC","03023601_OCP_SYNC","ABC_MONTHLY_030519","PROMAX_NORMAL_EDGE_ONLY","PROMAX_DIRECT_CONTROL_PROBE","PROMAX_CALIBRATION_LOCK","PROMAX_DYNAMIC_DRIVER_PORT","PROMAX_DRIVER_BOOT_DIAGNOSTICS","PROMAX_CLASSIFICATION_DEPOT","PROMAX_SESSION_REUSE","PROMAX_CSV_HEADER_DETECT","PROMAX_CSV_LEGACY_DOM","PROMAX_CSV_NATIVE_CLICK","PROMAX_CSV_CONFIGURED_DOWNLOAD_DIRS","PROMAX_CSV_TRUSTED_KEY","PROMAX_CSV_AUTHENTICATED_CAPTURE","PROMAX_EXCEL_COM_CAPTURE","AUTO_UPDATE_V2","RELEASE_SHA256","UPDATE_ROLLBACK","FUTURE_JOBS_V1","OOR_020502_AUTO","INVENTORY_COUNTS_021101","USER_IDLE_GATE","INVENTORY_COUNT_STATUS_" + String(inventoryCountRuntimeStatus).toUpperCase().replace(/[^A-Z0-9_]/g, "_"), "INVENTORY_COUNT_ERROR_" + (inventoryCountRuntimeError || "NONE"), "INVENTORY_COUNT_FAILURES_" + String(inventoryCountConsecutiveFailures), nextInventoryCountsRetryAt > Date.now() ? "INVENTORY_COUNT_RETRY_IN_" + String(Math.ceil((nextInventoryCountsRetryAt - Date.now()) / 60000)) + "M" : "INVENTORY_COUNT_RETRY_READY", edgeAvailable ? "EDGE_NATIVE_AVAILABLE" : "EDGE_PROBE_UNAVAILABLE", desktopUnlocked ? "EDGE_DESKTOP_UNLOCKED" : "EDGE_DESKTOP_LOCKED", idleMs===null ? "EDGE_IDLE_UNKNOWN" : (idleMs < IDLE_REQUIRED_MS ? "EDGE_IDLE_LT_30S" : "EDGE_IDLE_GTE_30S"), config.inventoryCounts && config.inventoryCounts.enabled === false ? "INVENTORY_COUNTS_CONFIG_DISABLED" : "INVENTORY_COUNTS_CONFIG_ENABLED"],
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
  let consecutive031120Failures = 0;
  let lastInventoryCountsCheck = 0;
  let inventoryCountConsecutiveFailures = 0;
  let nextInventoryCountsRetryAt = 0;
  async function maybeSyncInventoryCounts(force) {
    const now = Date.now();
    if (!force && now - lastInventoryCountsCheck < 5 * 60 * 1000) return;
    if (!force && nextInventoryCountsRetryAt && now < nextInventoryCountsRetryAt) return;

    // A remote force request may bypass the retry cadence, but never the
    // 30-second unlocked-desktop safety gate.
    const desktopStatus = desktopGate.status(existingEdge, IDLE_REQUIRED_MS);
    if (desktopStatus !== "ready") {
      inventoryCountRuntimeStatus = desktopStatus;
      inventoryCountRuntimeError = "";
      return;
    }

    lastInventoryCountsCheck = now;
    inventoryCountRuntimeStatus = "checking";
    inventoryCountRuntimeError = "";
    try {
      // Avoid a full synchronous Edge/UIA window scan before the inventory
      // action. The report operation performs targeted validation on demand.
      const result = await inventoryCounts.syncDaily({config:config,promax:promax,existingEdge:existingEdge,root:ROOT,log:log,force:!!force});
      inventoryCountRuntimeStatus = result && result.status ? String(result.status) : "unknown";
      inventoryCountRuntimeError = "";
      if (result && result.status === "saved") {
        inventoryCountConsecutiveFailures = 0;
        nextInventoryCountsRetryAt = 0;
        log("Conciliação 02.11.01 concluída para o depósito 6.");
      } else if (result && result.status === "already-saved") {
        inventoryCountConsecutiveFailures = 0;
        nextInventoryCountsRetryAt = 0;
        log("Conciliação 02.11.01: CSV e PDF do dia já existem; nenhuma sobrescrita necessária.");
      } else if (result && ["desktop-active","desktop-locked","promax-not-ready","disabled","another-computer-running"].includes(result.status)) {
        inventoryCountConsecutiveFailures = 0;
        nextInventoryCountsRetryAt = 0;
      }
    } catch (error) {
      const message = error && error.message ? error.message : String(error);
      inventoryCountRuntimeStatus = "error";
      inventoryCountRuntimeError = inventoryCountDiagnostics.inventoryCountErrorCode(message);
      inventoryCountConsecutiveFailures = Math.min(inventoryCountConsecutiveFailures + 1, 12);
      const retryDelay = inventoryCountRetry.retryDelayMs(inventoryCountConsecutiveFailures);
      nextInventoryCountsRetryAt = Date.now() + retryDelay;
      log("Falha na conciliação diária 02.11.01 [" + inventoryCountRuntimeError + "]: " + message +
        ". Nova tentativa em " + Math.ceil(retryDelay / 60000) + " minuto(s).", true);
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
      // Failed report recovery uses progressive retries (5, 10, 20, 40, then
      // 60 minutes). A retry is never allowed to bypass the desktop safety gate.
      const retryDelay = consecutive031120Failures > 0
        ? Math.min(60*60*1000, 5*60*1000*Math.pow(2, consecutive031120Failures-1))
        : 0;
      if (!force && Date.now()-last031120Run<retryDelay) return;

      const unlocked = existingEdge.desktopUnlocked();
      const idle = existingEdge.idleMilliseconds();
      if (!unlocked || idle === null || idle < IDLE_REQUIRED_MS) {
        log("Recebimento 03.11.20 aguardando 30 segundos sem uso do computador.");
        return;
      }
      if (task.force_run) {
        log("Recebimento 03.11.20: solicitação prioritária recebida; trava de 30 segundos mantida.");
      }

      last031120Run=Date.now();
      // Do not let a stale FORCE_RUN flag bypass local CSV-recovery rules.
      const safeTask = Object.assign({}, task, { force_run: false });
      const coverage=await backfill031120.run({api,promax,config,root:ROOT,parse:parse031120,log,task:safeTask});
      consecutive031120Failures = 0;
      log("03.11.20 concluído: "+coverage.months.length+" mês(es) com registros; "+coverage.unavailable.length+" mês(es) a verificar.");
    } catch (e) {
      last031120Run = Date.now();
      consecutive031120Failures = Math.min(consecutive031120Failures + 1, 5);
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
  let lastControlTowerPresence = null;
  process.on("SIGINT", function () { stopping = true; });
  process.on("SIGTERM", function () { stopping = true; });

  async function runControlTowerJob(towerJob) {
    const jobId = towerJob && towerJob.id;
    if (!jobId) return;
    const input = towerJob.input && typeof towerJob.input === "object" ? towerJob.input : {};
    if (!["03.05.26","03.11.29"].includes(input.routine_code)) {
      await controlTowerApi.fail({ job_id:jobId, error:"Rotina não suportada por esta versão do agente." }).catch(()=>{});
      log("Control Tower: tarefa recusada por código de rotina não suportado.", true);
      return;
    }

    const desktopStatus = desktopGate.status(existingEdge, IDLE_REQUIRED_MS);
    if (desktopStatus !== "ready") {
      await controlTowerApi.defer({
        job_id:jobId,
        reason:"Desktop bloqueado ou em uso; a rotina "+input.routine_code+" aguarda o computador ficar livre."
      });
      log("03.05.26 devolvida à fila: computador não está livre.");
      return;
    }

    let heartbeatTimer = null;
    const reportDate = String(input.report_date || input.date_from || "");
    try {
      heartbeatTimer = setInterval(function () {
        controlTowerApi.heartbeat({
          job_id:jobId,
          progress:{
            stage:"running",
            message:"Executando rotina "+input.routine_code+" no Promax.",
            routine_code:input.routine_code,
            report_date:reportDate
          }
        }).catch(function(error) {
          log("Heartbeat da Control Tower falhou: "+(error.message||String(error)),true);
        });
      },30000);

      const routineCode = input.routine_code;
      const routineName = routineCode === "03.05.26" ? "Relatório de Vales" : "Escala de Equipe";
      log("Control Tower: iniciando "+routineCode+" — "+routineName+" ("+reportDate+").");
      const result = routineCode === "03.05.26"
        ? await promax.export030526(towerJob,config,ROOT)
        : await promax.export031129(towerJob,config,ROOT);
      if (!result || !result.path || !fs.existsSync(result.path)) {
        throw new Error(routineCode+" terminou sem arquivo de relatório.");
      }

      const fileName = path.basename(result.path);
      const extension = result.format === "pdf" ? "pdf" : "csv";
      const contentType = extension === "pdf" ? "application/pdf" : "text/csv";
      const bytes = fs.readFileSync(result.path);
      const prepared = await controlTowerApi.prepareUpload({
        job_id:jobId,
        file_name:fileName,
        content_type:contentType
      });
      await controlTowerApi.uploadSigned(prepared,bytes);

      await controlTowerApi.complete({
        job_id:jobId,
        operational_date:reportDate,
        output:{
          routine_code:routineCode,
          routine_name:routineName,
          report_date:reportDate,
          classification:routineCode === "03.05.26" ? "Vale" : "Geral",
          format:extension,
          line_count:result.line_count || null,
          captured_at:new Date().toISOString(),
          stage:"report-retrieved"
        },
        files:[{
          path:prepared.path,
          file_name:fileName,
          content_type:contentType
        }]
      });
      log("Control Tower: relatório "+routineCode+" recebido ("+extension.toUpperCase()+").");
    } catch (error) {
      const message=error && error.message ? error.message : String(error);
      await controlTowerApi.fail({job_id:jobId,error:message}).catch(function(apiError){
        log("Falha ao registrar erro da Control Tower: "+(apiError.message||String(apiError)),true);
      });
      log("Falha na rotina "+input.routine_code+": "+message,true);
    } finally {
      if (heartbeatTimer) clearInterval(heartbeatTimer);
    }
  }

  while (!stopping) {
    let job = null;
    try {
      if (Date.now()-lastBackgroundPing>=30000) {
        lastBackgroundPing=Date.now();
        const agentInfo = await info();
        const pingResult = await api.ping(agentInfo).catch(e=>{log("Estado do agente: "+e.message,true);return null;});
        const towerPing = await controlTowerApi.ping(agentInfo).catch(e=>({ok:false,error:e.message||String(e)}));
        const towerState = towerPing && towerPing.ok
          ? "online:" + String(towerPing.node && towerPing.node.slot_code || "unknown")
          : "error:" + String(towerPing && towerPing.error || "Falha na conexão");
        if (towerState !== lastControlTowerPresence) {
          lastControlTowerPresence = towerState;
          if (towerState.startsWith("online:")) {
            log("Control Tower conectada: " + String(towerPing.node.display_name || towerPing.node.slot_code) + ".");
          } else {
            log("Control Tower indisponível: " + towerState.slice(6), true);
          }
        }
        if (pingResult && pingResult.node && pingResult.node.inventory_count_force_requested &&
            desktopGate.status(existingEdge, IDLE_REQUIRED_MS) === "ready") {
          log("02.11.01: comando remoto recebido; desktop desbloqueado e ocioso por 30 segundos.");
          await maybeSyncInventoryCounts(true);
          log("02.11.01: resultado da execução forçada = " + inventoryCountRuntimeStatus +
            (inventoryCountRuntimeError ? " · " + inventoryCountRuntimeError : "") + ".");
          // Keep the force flag pending if the operator resumed activity between
          // the preflight check and the report action.
          if (!["desktop-active","desktop-locked"].includes(inventoryCountRuntimeStatus)) {
            await api.inventoryCountForceAck().catch(e=>log("Falha ao confirmar consumo do comando 02.11.01: "+e.message,true));
          }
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
      const desktopStatus = desktopGate.status(existingEdge, IDLE_REQUIRED_MS);
      if (desktopStatus !== "ready") {
        if (!["saved","already-saved","error","another-computer-running","promax-not-ready","disabled","desktop-locked","desktop-active"].includes(inventoryCountRuntimeStatus)) {
          inventoryCountRuntimeStatus = desktopStatus;
          inventoryCountRuntimeError = "";
        }
        await sleep(5000);
        continue;
      }
      await maybeSyncInventoryCounts(false);

      // A 02.11.01 export uses SendInput to operate the same Edge desktop.
      // Recheck idleness after it finishes, before claiming 02.05.01, so the
      // agent cannot claim and immediately defer its own job.
      const postCountDesktopStatus = desktopGate.status(existingEdge, IDLE_REQUIRED_MS);
      if (postCountDesktopStatus !== "ready") {
        if (!["saved","already-saved","error","another-computer-running","promax-not-ready","disabled","desktop-locked","desktop-active"].includes(inventoryCountRuntimeStatus)) {
          inventoryCountRuntimeStatus = postCountDesktopStatus;
          inventoryCountRuntimeError = "";
        }
        await sleep(5000);
        continue;
      }

      // A fila da Control Tower é independente da fila Puxada. O agente
      // consulta a Tower primeiro quando o desktop está livre e só então
      // continua com a fila antiga se não houver uma tarefa da Tower.
      try {
        const towerResponse = await controlTowerApi.poll();
        if (towerResponse && towerResponse.job) {
          const taskStillQuiet = existingEdge.desktopUnlocked() &&
            (existingEdge.idleMilliseconds() ?? 0) >= IDLE_REQUIRED_MS;
          if (!taskStillQuiet) {
            await controlTowerApi.defer({
              job_id:towerResponse.job.id,
              reason:"Desktop voltou a ser usado após a reserva da tarefa."
            });
            log("03.05.26 devolvida à fila: houve atividade no computador.");
          } else {
            await runControlTowerJob(towerResponse.job);
          }
          job = null;
          await sleep(1200);
          continue;
        }
      } catch (towerError) {
        log("Fila da Control Tower indisponível: "+(towerError.message||String(towerError)),true);
      }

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
