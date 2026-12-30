const fs = require("fs");
const os = require("os");
const path = require("path");

const { AgentApi } = require("./lib/api");
const { ControlTowerApi } = require("./lib/control-tower");
const valesPcf = require("./lib/vales-pcf");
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
const pcfCleanup=require("./lib/pcf-cleanup");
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
        capabilities: ["CONTROL_TOWER_BRIDGE_V1","EDGE_NORMAL_STATUS_" + promax.normalEdgeStatus(),"020501_SYNC","03023601_OCP_SYNC","ABC_MONTHLY_030519","PROMAX_NORMAL_EDGE_ONLY","PROMAX_DIRECT_CONTROL_PROBE","PROMAX_CALIBRATION_LOCK","PROMAX_DYNAMIC_DRIVER_PORT","PROMAX_DRIVER_BOOT_DIAGNOSTICS","PROMAX_CLASSIFICATION_DEPOT","PROMAX_SESSION_REUSE","PROMAX_CSV_HEADER_DETECT","PROMAX_CSV_LEGACY_DOM","PROMAX_CSV_NATIVE_CLICK","PROMAX_CSV_CONFIGURED_DOWNLOAD_DIRS","PROMAX_CSV_TRUSTED_KEY","PROMAX_CSV_AUTHENTICATED_CAPTURE","PROMAX_EXCEL_COM_CAPTURE","AUTO_UPDATE_V2","RELEASE_SHA256","UPDATE_ROLLBACK","FUTURE_JOBS_V1","PCF_TWO_STAGE_PRINT_V1","PCF_BROWSER_PRINT_PREVIEW_V1","OOR_020502_AUTO",],
        update_status: "current",
        update_target_version: VERSION
      }).catch(function(){});
    } catch (e) {
      const message = e && e.message ? e.message : String(e);
      log("Abrir Promax falhou: " + message, true);
      await api.updateState({
        agent_version: VERSION,
        updater_version: updater.UPDATER_VERSION,
        capabilities: ["CONTROL_TOWER_BRIDGE_V1","VALES_REPORT_030526","EDGE_NORMAL_STATUS_" + promax.normalEdgeStatus(),"020501_SYNC","03023601_OCP_SYNC","ABC_MONTHLY_030519","PROMAX_NORMAL_EDGE_ONLY","PROMAX_DIRECT_CONTROL_PROBE","PROMAX_CALIBRATION_LOCK","PROMAX_DYNAMIC_DRIVER_PORT","PROMAX_DRIVER_BOOT_DIAGNOSTICS","PROMAX_CLASSIFICATION_DEPOT","PROMAX_SESSION_REUSE","PROMAX_CSV_HEADER_DETECT","PROMAX_CSV_LEGACY_DOM","PROMAX_CSV_NATIVE_CLICK","PROMAX_CSV_CONFIGURED_DOWNLOAD_DIRS","PROMAX_CSV_TRUSTED_KEY","PROMAX_CSV_AUTHENTICATED_CAPTURE","PROMAX_EXCEL_COM_CAPTURE","AUTO_UPDATE_V2","RELEASE_SHA256","UPDATE_ROLLBACK","FUTURE_JOBS_V1","PCF_TWO_STAGE_PRINT_V1","PCF_BROWSER_PRINT_PREVIEW_V1","OOR_020502_AUTO",],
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
      capabilities: ["EDGE_NORMAL_STATUS_" + promax.normalEdgeStatus(),"020501_SYNC","03023601_OCP_SYNC","ABC_MONTHLY_030519","PROMAX_NORMAL_EDGE_ONLY","PROMAX_DIRECT_CONTROL_PROBE","PROMAX_CALIBRATION_LOCK","PROMAX_DYNAMIC_DRIVER_PORT","PROMAX_DRIVER_BOOT_DIAGNOSTICS","PROMAX_CLASSIFICATION_DEPOT","PROMAX_SESSION_REUSE","PROMAX_CSV_HEADER_DETECT","PROMAX_CSV_LEGACY_DOM","PROMAX_CSV_NATIVE_CLICK","PROMAX_CSV_CONFIGURED_DOWNLOAD_DIRS","PROMAX_CSV_TRUSTED_KEY","PROMAX_CSV_AUTHENTICATED_CAPTURE","PROMAX_EXCEL_COM_CAPTURE","AUTO_UPDATE_V2","RELEASE_SHA256","UPDATE_ROLLBACK","FUTURE_JOBS_V1","PCF_TWO_STAGE_PRINT_V1","PCF_BROWSER_PRINT_PREVIEW_V1","OOR_020502_AUTO","USER_IDLE_GATE",edgeAvailable ? "EDGE_NATIVE_AVAILABLE" : "EDGE_PROBE_UNAVAILABLE", desktopUnlocked ? "EDGE_DESKTOP_UNLOCKED" : "EDGE_DESKTOP_LOCKED", idleMs===null ? "EDGE_IDLE_UNKNOWN" : (idleMs < IDLE_REQUIRED_MS ? "EDGE_IDLE_LT_30S" : "EDGE_IDLE_GTE_30S")],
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
    if (!["03.05.26","03.11.29","03.03.22","PCF_GENERATE","PCF_PRINT"].includes(input.routine_code)) {
      await controlTowerApi.fail({ job_id:jobId, error:"Rotina não suportada por esta versão do agente." }).catch(()=>{});
      log("Control Tower: tarefa recusada por código de rotina não suportado.", true);
      return;
    }

    if (desktopGate.requiresIdleDesktop(input.routine_code)) {
      const desktopStatus = desktopGate.status(existingEdge, IDLE_REQUIRED_MS);
      if (desktopStatus !== "ready") {
        await controlTowerApi.defer({
          job_id:jobId,
          reason:"Desktop bloqueado ou em uso; a rotina "+input.routine_code+" aguarda o computador ficar livre."
        });
        log(input.routine_code+" devolvida à fila: computador não está livre.");
        return;
      }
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
      const routineName = routineCode === "03.05.26" ? "Relatório de Vales"
        : routineCode === "03.11.29" ? "Escala de Equipe"
          : routineCode === "03.03.22" ? "Relatório de Prestação de Contas"
            : routineCode === "PCF_GENERATE" ? "Geração dos PCFs para revisão" : "Abrir a tela de impressão dos PCFs gerados";
      log("Control Tower: iniciando "+routineCode+" — "+routineName+" ("+reportDate+").");

      if (routineCode === "PCF_GENERATE") {
        const source = await controlTowerApi.preparePcfSources({ job_id:jobId });
        const sources = source && source.sources || {};
        if (!sources.vales?.signed_url || !sources.team?.signed_url || !sources.prestacao?.signed_url) {
          throw new Error("A Control Tower não retornou os três relatórios de origem necessários para os PCFs.");
        }
        const downloaded = await Promise.all([
          controlTowerApi.downloadSigned(sources.vales.signed_url),
          controlTowerApi.downloadSigned(sources.team.signed_url),
          controlTowerApi.downloadSigned(sources.prestacao.signed_url)
        ]);
        const sourceBuffers = {
          vales:downloaded[0], team:downloaded[1], prestacao:downloaded[2]
        };
        const driverConflicts = valesPcf.findDriverConflicts(input, sourceBuffers);
        const requestedDriverOverrides = Array.isArray(input.driver_overrides) ? input.driver_overrides : [];
        // Regra operacional permanente: sem escolha manual explícita, divergências
        // entre 03.05.26 e 03.11.29 usam o motorista do relatório de Vales.
        const driverOverrides = driverConflicts.length && requestedDriverOverrides.length === 0
          ? driverConflicts.map(item => ({ map_number:item.map_number, source:"vales" }))
          : requestedDriverOverrides;
        if (driverConflicts.length && driverOverrides.length !== driverConflicts.length) {
          const maps = driverConflicts.map(item => item.map_number).join(", ");
          const message = "A seleção explícita de motoristas está incompleta para os mapas " + maps + ".";
          await controlTowerApi.fail({
            job_id:jobId,
            error:message,
            output:{
              stage:"awaiting-driver-resolution",
              needs_driver_resolution:true,
              driver_conflicts:driverConflicts
            }
          });
          log("Control Tower: " + message + " Nenhum PCF foi gerado ou enviado à impressora.");
          return;
        }
        const generationInput = { ...input, driver_overrides:driverOverrides };
        if (driverConflicts.length && requestedDriverOverrides.length === 0) {
          generationInput.driver_policy = "prefer-03.05.26-vales";
          log("Control Tower: " + driverConflicts.length + " divergência(s) de motorista resolvida(s) automaticamente pelo 03.05.26 (Vales): " +
            driverConflicts.map(item => item.map_number).join(", ") + ".");
        }
        const generated = valesPcf.preparePcfDocuments(generationInput, sourceBuffers, ROOT);
        const ignoredRows = Number(generated.ignored_rows_without_title_number || 0);
        const ignoredAmount = Number(generated.ignored_amount_without_title_number_cents || 0);
        const ignoredSummary = ignoredRows
          ? " " + ignoredRows + " linha(s) sem número de título foram ignoradas (R$ " + valesPcf.moneyBR(ignoredAmount) + " excluídos)."
          : "";
        await controlTowerApi.heartbeat({
          job_id:jobId,
          progress:{
            stage:"pcf-generated",
            message:generated.document_count+" PCFs gerados para "+generated.map_count+" mapas do relatório 03.05.26."+ignoredSummary,
            routine_code:routineCode,
            report_date:reportDate,
            document_count:generated.document_count,
            map_count:generated.map_count,
            total_cents:generated.vale_total_cents,
            ignored_rows_without_title_number:ignoredRows,
            ignored_amount_without_title_number_cents:ignoredAmount
          }
        });

        const uploaded = [];
        for (const document of generated.documents) {
          const bytes = fs.readFileSync(document.path);
          const prepared = await controlTowerApi.prepareUpload({
            job_id:jobId,
            file_name:document.file_name,
            content_type:"application/pdf"
          });
          await controlTowerApi.uploadSigned(prepared,bytes);
          uploaded.push({
            path:prepared.path,
            file_name:document.file_name,
            content_type:"application/pdf",
            map_number:document.map_number,
            vale_references:document.vale_references,
            plate:document.plate,
            driver_code:document.driver_code,
            driver_name:document.driver_name,
            driver_source:document.driver_source,
            recipient_code:document.recipient_code,
            recipient_name:document.recipient_name,
            recipient_role:document.recipient_role,
            amount_cents:document.amount_cents,
            page_count:document.page_count
          });
        }


        if (!generated.print_preview?.pdf_path || !generated.print_preview?.pdf_file_name ||
            !generated.print_preview?.html_path || !generated.print_preview?.html_file_name ||
            !generated.print_preview?.page_count) {
          throw new Error("O PDF consolidado e a tela HTML de impressão não foram gerados corretamente.");
        }
        const previewPdfBytes = fs.readFileSync(generated.print_preview.pdf_path);
        const previewPdfUpload = await controlTowerApi.prepareUpload({
          job_id:jobId,
          file_name:generated.print_preview.pdf_file_name,
          content_type:"application/pdf"
        });
        await controlTowerApi.uploadSigned(previewPdfUpload,previewPdfBytes);
        const previewHtmlBytes = fs.readFileSync(generated.print_preview.html_path);
        const previewHtmlUpload = await controlTowerApi.prepareUpload({
          job_id:jobId,
          file_name:generated.print_preview.html_file_name,
          content_type:"text/html; charset=utf-8"
        });
        await controlTowerApi.uploadSigned(previewHtmlUpload,previewHtmlBytes);

        const registered = await controlTowerApi.registerPcfDocuments({
          job_id:jobId,
          prestacao_batch_id:input.source_prestacao_batch_id,
          output:{
            report_date:reportDate,
            map_count:generated.map_count,
            document_count:generated.document_count,
            vale_total_cents:generated.vale_total_cents,
            ignored_rows_without_title_number:ignoredRows,
            ignored_amount_without_title_number_cents:ignoredAmount,
            maps:generated.maps
          },
          documents:uploaded
        });
        const records = Array.isArray(registered.documents) ? registered.documents : [];
        if (records.length !== generated.documents.length) {
          throw new Error("A Control Tower não confirmou todos os documentos PCF gerados.");
        }
        await controlTowerApi.finishPcfGeneration({
          job_id:jobId,
          output:{
            report_date:reportDate,
            map_count:generated.map_count,
            document_count:generated.document_count,
            vale_total_cents:generated.vale_total_cents,
            ignored_rows_without_title_number:ignoredRows,
            ignored_amount_without_title_number_cents:ignoredAmount,
            generated_count:generated.document_count,
            stage:"ready-for-operator-print",
            print_preview:{
              storage_path:previewHtmlUpload.path,
              file_name:generated.print_preview.html_file_name,
              page_count:generated.print_preview.page_count,
              pdf_storage_path:previewPdfUpload.path,
              pdf_file_name:generated.print_preview.pdf_file_name
            },
            maps:generated.maps
          }
        });
        log("Control Tower: "+generated.document_count+" PCFs gerados e disponíveis para revisão. "+ignoredRows+" linha(s) sem número de título ignoradas; valor excluído: R$ "+valesPcf.moneyBR(ignoredAmount)+". Nenhum documento foi enviado à impressora.");
        return;
      }

      if (routineCode === "PCF_PRINT") {
        const queued = await controlTowerApi.preparePcfPrintDocuments({ job_id:jobId });
        const records = Array.isArray(queued.documents) ? queued.documents : [];
        const preview = queued.print_preview || {};
        if (!records.length || records.length > 200 || !preview.signed_url || !preview.file_name) {
          throw new Error("A Control Tower não retornou uma tela HTML válida para a pré-visualização.");
        }
        const bytes = await controlTowerApi.downloadSigned(preview.signed_url);
        const htmlHead = bytes.subarray(0,512).toString("utf8").replace(/^\uFEFF/,"").trimStart().toLowerCase();
        if (!htmlHead.startsWith("<!doctype html") || !htmlHead.includes("<html")) {
          throw new Error("A tela consolidada de impressão não é um HTML válido. Nenhuma impressão foi enviada.");
        }
        const previewDir = path.resolve(ROOT,"..","data","pcf-print-preview");
        fs.mkdirSync(previewDir,{recursive:true});
        const safeDate = reportDate.replace(/[^0-9-]/g,"") || "sem-data";
        const safeName = path.basename(String(preview.file_name || "PCF_IMPRESSAO.html")).replace(/[^A-Za-z0-9._-]/g,"_");
        const localPath = path.join(previewDir,jobId.slice(0,8)+"-"+safeName);
        fs.writeFileSync(localPath,bytes);

        const opened = await valesPcf.openPrintPreview(localPath);
        await controlTowerApi.finishPcfPreview({
          job_id:jobId,
          output:{
            report_date:reportDate,
            document_count:records.length,
            page_count:Number(preview.page_count||0),
            sheet_count:Number(preview.sheet_count || Math.ceil(Number(preview.page_count||0) / 2)),
            print_configuration:{
              paper:"A4",
              orientation:"portrait",
              copies:1,
              duplex:"long-edge",
              sides_per_recipient:2
            },
            preview_file_name:preview.file_name,
            local_preview_path:localPath,
            viewer:opened.viewer,
            stage:"print-preview-opened",
            print_semantics:"operator-confirms-in-browser"
          }
        });
        log("Control Tower: tela de impressão dos "+records.length+" PCFs aberta. Configuração recomendada: A4, frente e verso (virar na borda longa), uma cópia. Cada recebedor começa na frente de uma folha. Confirme a opção duplex na janela do navegador; nenhuma impressão é enviada automaticamente.");
        return;
      }

      const result = routineCode === "03.05.26"
        ? await promax.export030526(towerJob,config,ROOT)
        : routineCode === "03.11.29"
          ? await promax.export031129(towerJob,config,ROOT)
          : await promax.export030322(towerJob,config,ROOT);
      if (!result || !result.path || !fs.existsSync(result.path)) {
        throw new Error(routineCode+" terminou sem arquivo de relatório.");
      }

      const fileName = path.basename(result.path);
      const extension = ["pcf","pdf","csv"].includes(result.format) ? result.format : "csv";
      const contentType = extension === "pdf" ? "application/pdf" :
        extension === "pcf" ? "application/octet-stream" : "text/csv";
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
          classification:routineCode === "03.05.26" ? "Vale" :
            routineCode === "03.11.29" ? "Geral" : null,
          filter_snapshot:result.filter_snapshot || null,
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
      const cleanup = pcfCleanup.runDailyPcfCleanup(ROOT);
      if (cleanup.performed && (cleanup.removedOutputDirs || cleanup.removedPreviewFiles)) {
        log("Limpeza diária PCF (" + cleanup.currentDay + "): " + cleanup.removedOutputDirs + " pasta(s) de geração e " + cleanup.removedPreviewFiles + " prévia(s) temporária(s) removidas. PDFs salvos pelo operador não são afetados.");
      }
      if (Date.now()-lastBackgroundPing>=30000) {
        lastBackgroundPing=Date.now();
        const agentInfo = await info();
        await api.ping(agentInfo).catch(e=>{log("Estado do agente: "+e.message,true);return null;});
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

      }
      if (await maybeUpdate(false)) return;
      outlookSegmentations.kick(api,log);
      await efdSync.sync(api,log).catch(e=>log("EFD: "+e.message,true));
      await abcSync.sync(api,promax,config,ROOT,log);
      await maybeSync031120(false);
      await maybeSyncOor(false);
      await ocpSync.sync(api,promax,config,ROOT,log);
      // A impressão PCF usa somente PDFs já gerados e SumatraPDF em segundo
      // plano; não controla o Promax nem precisa da janela ociosa.
      const desktopStatus = desktopGate.status(existingEdge, IDLE_REQUIRED_MS);
      const desktopReady = desktopStatus === "ready";

      // A Control Tower pode retirar PCF_PRINT mesmo durante o uso do desktop.
      // As rotinas que interagem com o Promax continuam protegidas pela trava.
      try {
        const towerResponse = await controlTowerApi.poll({ desktop_ready: desktopReady });
        if (towerResponse && towerResponse.job) {
          const input = towerResponse.job.input && typeof towerResponse.job.input === "object"
            ? towerResponse.job.input : {};
          const taskNeedsIdle = desktopGate.requiresIdleDesktop(input.routine_code);
          const taskStillQuiet = !taskNeedsIdle || desktopGate.status(existingEdge, IDLE_REQUIRED_MS) === "ready";
          if (!taskStillQuiet) {
            await controlTowerApi.defer({
              job_id:towerResponse.job.id,
              reason:"Desktop voltou a ser usado após a reserva da tarefa."
            });
            log(String(input.routine_code || "Rotina")+" devolvida à fila: houve atividade no computador.");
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

      // Enquanto o desktop estiver ativo, não consulte a fila antiga nem
      // execute rotinas que dependem da interface do Promax.
      if (!desktopReady) {
        await sleep(5000);
        continue;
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
