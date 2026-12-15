"use strict";
const assert=require("assert"),fs=require("fs"),os=require("os"),path=require("path");
const inventory=require("../lib/inventory-counts");
const diagnostics=require("../lib/inventory-counts-diagnostics");
const base=fs.mkdtempSync(path.join(os.tmpdir(),"inventory-counts-"));
assert.strictEqual(
 diagnostics.inventoryCountErrorCode("EDGE_NATIVE_021101-filter-controls-not-found:count-column-header-or-rows:h=1:n=8:u=0:c=8:a=0:m=0"),
 "GRADE_H1N8U0C8A0M0"
);
assert.strictEqual(
 diagnostics.inventoryCountErrorCode("EDGE_NATIVE_021101-filter-controls-not-found:count-column-ambiguous:h=2:n=8:u=8:c=8:a=8:m=16"),
 "GRADE_H2N8U8C8A8M16"
);
assert.strictEqual(
 diagnostics.inventoryCountErrorCode("021101_PDF_DOWNLOAD_TIMEOUT: no-dialog; hotkey=alt-s-sent; recent=0; partial=0"),
 "DOWNLOAD_PDF_TIMEOUT_NO_DIALOG_ALT_S_SENT_N0_P0"
);

assert.strictEqual(
 diagnostics.inventoryCountErrorCode("EDGE_NATIVE_shortcut-no-report-window:visible=1:minimized=1:enabled=1:foreground=0_stage_shortcut021101"),
 "ATALHO_V1_M1_E1_FG0"
);
assert.strictEqual(
 diagnostics.inventoryCountErrorCode("EDGE_NATIVE_shortcut-controls-not-found:f=2:b=1:m=0_stage_shortcut"),
 "ATALHO_F2_B1_M0"
);
assert.strictEqual(
 diagnostics.inventoryCountErrorCode("EDGE_NATIVE_shortcut-controls-not-found:f=2:b=0:m=0:p=18:h=0:u=0_stage_shortcut021101"),
 "ATALHO_F2_B0_M0_P18_H0_U0"
);
assert.strictEqual(
 diagnostics.inventoryCountErrorCode("EDGE_NATIVE_shortcut-button-element-type-mismatch:parent-depth=3_stage_shortcut021101"),
 "ATALHO_BUTTON_ELEMENT_TYPE_MISMATCH_P3"
);
assert.strictEqual(
 diagnostics.inventoryCountErrorCode("EDGE_NATIVE_021101-filter-controls-not-found:filter-fields:warehouse=1:deposit=2:area=0:edits=63:combos=1:wlabels=3:dlabels=3:alabels=0:returned=0:sector=0:local=0:zone=0:street=0:aisle=0:rack=0:address=1:streetfields=0:geometryarea=0:endereco=0:posicao=0:grows=5:gpairrows=1:gpairs=0:gambig=1"),
 "F_W1D2A0E63C1WL3DL3AL0B0S0L0Z0R0I0P0N1U0G0X0Y0_GR5_GB1_GP0_GA1"
);
assert.strictEqual(
 diagnostics.inventoryCountErrorCode("EDGE_NATIVE_shortcut-window-disabled_stage_shortcut021101"),
 "ATALHO_JANELA_DESABILITADA"
);
assert.strictEqual(
 diagnostics.inventoryCountErrorCode("EDGE_NATIVE_shortcut-value-set-or-readback-failed_stage_shortcut"),
 "ATALHO_VALUE_SET_OR_READBACK_FAILED"
);
assert.strictEqual(
 diagnostics.inventoryCountErrorCode("EDGE_NATIVE_shortcut-button-invoke-or-default-action-failed_stage_shortcut"),
 "ATALHO_BUTTON_INVOKE_OR_DEFAULT_ACTION_FAILED"
);
assert.strictEqual(
 diagnostics.inventoryCountErrorCode("EDGE_NATIVE_window-not-foreground:exists=1:visible=1:minimized=0:foreground=0:enabled=1:popup=0:popup_visible=0:popup_enabled=0:popup_class=Chrome_WidgetWin_1_stage_shortcut"),
 "FOCUS_E1_V1_M0_FG0_N1_P0_PV0_PE0_CCHROME_WIDGETWIN_1"
);
assert.strictEqual(
 diagnostics.inventoryCountErrorCode("021101_CSV_DOWNLOAD_TIMEOUT: no-dialog; hotkey=enter+alt-s-sent; recent=1; partial=1"),
 "DOWNLOAD_CSV_TIMEOUT_NO_DIALOG_ENTER_ALT_S_SENT_N1_P1"
);

(async function(){
 try{
  const now=new Date("2026-11-26T15:00:00.000Z");
  const p=inventory.buildPaths(base,"2026-11-26");
  assert.strictEqual(p.monthFolder,"11. Novembro");
  assert.strictEqual(p.baseName,"26.11 - CONTAGEM DEVOLUÇÃO");
  assert.strictEqual(path.basename(p.csvFile),"26.11 - CONTAGEM DEVOLUÇÃO.csv.inf");
  assert.strictEqual(path.basename(p.pdfFile),"26.11 - CONTAGEM DEVOLUÇÃO.pdf");
  assert.strictEqual(path.basename(p.completionFile),".agent-count-20261126.json");
  const created=inventory.ensureOutputDirectories(base,"2026-11-26",null);
  for(const d of [created.monthDirectory,created.depositDirectory,created.csvDirectory,created.pdfDirectory])assert.ok(fs.statSync(d).isDirectory());
  assert.strictEqual(inventory.ensureOutputDirectories(base,"2026-11-26",null).monthDirectory,created.monthDirectory);

  let exports=0,exportJob=null,idleMs=0;
  const sourceDir=path.join(base,"source");fs.mkdirSync(sourceDir);
  const csvSource=path.join(sourceDir,"count.csv.inf"),pdfSource=path.join(sourceDir,"count.pdf");
  fs.writeFileSync(csvSource,"sku;produto\n"+ "123;Produto de teste\n".repeat(6));
  fs.writeFileSync(pdfSource,"%PDF-1.4\n"+ "conteudo de teste ".repeat(8));
  const opts={
    config:{inventoryCounts:{baseDirectory:base,deposits:[{
      id:"6",countId:"6",sector:"DEVOLUÇÃO",label:"DEVOLUÇÃO",
      warehouse:"1",areaFrom:"1",areaTo:"1",folder:"06 - Depósito DEVOLUÇÃO"
    }]}},
    existingEdge:{desktopUnlocked:()=>true,idleMilliseconds:()=>idleMs},
    promax:{isConfigured:async()=>true,exportInventoryCount:async(job)=>{exports++;exportJob=job;return{csvPath:csvSource,pdfPath:pdfSource};}},
    root:base,now,log:()=>{}
  };
  const blocked=await inventory.syncDaily({...opts,force:false});
  assert.strictEqual(blocked.status,"desktop-active");
  assert.strictEqual(exports,0);

  const forcedWhileActive=await inventory.syncDaily({...opts,force:true});
  assert.strictEqual(forcedWhileActive.status,"desktop-active");
  assert.strictEqual(exports,0);

  idleMs=30000;
  const originalReadinessCheck=opts.promax.isConfigured;
  opts.promax.isConfigured=async()=>{idleMs=0;return true;};
  const resumedDuringReadiness=await inventory.syncDaily({...opts,force:true});
  assert.strictEqual(resumedDuringReadiness.status,"desktop-active");
  assert.strictEqual(exports,0);
  opts.promax.isConfigured=originalReadinessCheck;

  idleMs=30000;
  const forced=await inventory.syncDaily({...opts,force:true});
  assert.strictEqual(forced.status,"saved");
  assert.strictEqual(exports,1);
  assert.deepStrictEqual(exportJob,{
    warehouse:"1",depositFrom:"6",depositTo:"6",
    areaFrom:"1",areaTo:"1",countId:"6"
  });
  assert.ok(inventory.pairExists(created));
  assert.ok(fs.readFileSync(created.csvFile,"utf8").startsWith("sku;produto"));
  assert.ok(fs.readFileSync(created.pdfFile).subarray(0,5).toString("ascii")==="%PDF-");
  const selection={date:"2026-11-26",depositId:"6",countId:"6",sector:"DEVOLUÇÃO",warehouse:"1",areaFrom:"1",areaTo:"1"};
  assert.strictEqual(inventory.isVerifiedPair(created,selection),true);

  const repeated=await inventory.syncDaily({...opts,force:true});
  assert.strictEqual(repeated.status,"already-saved");
  assert.strictEqual(exports,1);

  // Files from older runs without a selection proof must be regenerated once.
  fs.unlinkSync(created.completionFile);
  const regenerated=await inventory.syncDaily({...opts,force:true});
  assert.strictEqual(regenerated.status,"saved");
  assert.strictEqual(exports,2);
  assert.strictEqual(inventory.isVerifiedPair(created,selection),true);
  const finalRepeat=await inventory.syncDaily({...opts,force:true});
  assert.strictEqual(finalRepeat.status,"already-saved");
  assert.strictEqual(exports,2);
  console.log("inventory-counts: Devolução 6/6 selection marker + regeneration + idempotency OK");
 } finally {
  fs.rmSync(base,{recursive:true,force:true});
 }
})().catch(e=>{console.error(e);process.exitCode=1;});
