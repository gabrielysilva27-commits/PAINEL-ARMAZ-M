function inventoryCountErrorCode(message) {
  const raw = String(message || "unknown");
  if (/CONTAGEM de Estoque.*não está acessível|Pasta-base de contagens não acessível/i.test(raw)) return "PASTA_BASE_NAO_ACESSIVEL";
  if (/021101_EDGE_NATIVE_UNAVAILABLE|EDGE_NATIVE_ACTION_UNAVAILABLE/i.test(raw)) return "EDGE_NATIVO_INDISPONIVEL";
  if (/window-not-found|JANELA_021101_NAO_ENCONTRADA/i.test(raw)) return "JANELA_021101_NAO_ENCONTRADA";
  if (/count-selection-mismatch|count-selection-total|count-checkbox-state-unavailable|count-checkbox-readback-unavailable/i.test(raw)) return "CONTAGEM_6_NAO_MARCADA";
  const gridDiag=raw.match(/count-column-(?:header-or-rows|ambiguous):h=(\d+):n=(\d+):u=(\d+):c=(\d+):a=(\d+):m=(\d+)/i);
  if(gridDiag) return "GRADE_H"+gridDiag[1]+"N"+gridDiag[2]+"U"+gridDiag[3]+"C"+gridDiag[4]+"A"+gridDiag[5]+"M"+gridDiag[6];
  if (/count-row-ambiguous/i.test(raw)) return "CONTAGEM_6_AMBIGUA";
  if (/count-column-ambiguous|count-column-header-or-rows/i.test(raw)) return "GRADE_CONTAGEM_NAO_RECONHECIDA";
  if (/visualizar-click-failed/i.test(raw)) return "CLIQUE_VISUALIZAR_FALHOU";
  if (/visualizar-results-timeout/i.test(raw)) return "RESULTADO_NAO_CARREGOU_APOS_VISUALIZAR";
  const overlap = raw.match(/filter-fields-overlap:(\d+):(\d+)/i);
  if (overlap) return "FILTER_OVERLAP_" + overlap[1] + "_" + overlap[2];
  if (/filter-fields-overlap/i.test(raw)) return "FILTER_FIELDS_OVERLAP";
  const readback = raw.match(/filter-readback-(warehouse|deposit-from|deposit-to|area-from|area-to)/i);
  if (readback) return "FILTER_READBACK_" + readback[1].replace(/-/g, "_").toUpperCase();
  const filterCounts = raw.match(/filter-fields:warehouse=(\d+):deposit=(\d+):area=(\d+):edits=(\d+):combos=(\d+):wlabels=(\d+):dlabels=(\d+):alabels=(\d+):returned=(\d+):sector=(\d+):local=(\d+):zone=(\d+):street=(\d+):aisle=(\d+):rack=(\d+):address=(\d+)(?::streetfields=(\d+):geometryarea=(\d+):endereco=(\d+):posicao=(\d+)(?::grows=(\d+):gpairrows=(\d+):gpairs=(\d+):gambig=(\d+))?)?/i);
  if (filterCounts) {
    const [,w,d,a,e,c,wl,dl,al,rb,se,lo,zo,st,ai,ra,en,ruaFields,geometryArea,endereco,posicao,geometryRows,geometryPairRows,geometryPairs,geometryAmbiguous] = filterCounts;
    // Compact code keeps every counter below the telemetry value limit.
    return "F_W" + w + "D" + d + "A" + a + "E" + e + "C" + c +
      "WL" + wl + "DL" + dl + "AL" + al + "B" + rb +
      "S" + se + "L" + lo + "Z" + zo + "R" + st + "I" + ai + "P" + ra + "N" + en +
      (ruaFields !== undefined ? "U" + ruaFields : "") +
      (geometryArea !== undefined ? "G" + geometryArea : "") +
      (endereco !== undefined ? "X" + endereco : "") +
      (posicao !== undefined ? "Y" + posicao : "") +
      (geometryRows !== undefined ? "_GR" + geometryRows : "") +
      (geometryPairRows !== undefined ? "_GB" + geometryPairRows : "") +
      (geometryPairs !== undefined ? "_GP" + geometryPairs : "") +
      (geometryAmbiguous !== undefined ? "_GA" + geometryAmbiguous : "");
  }
  if (/shortcut-window-disabled/i.test(raw)) return "ATALHO_JANELA_DESABILITADA";
  const shortcutWindow = raw.match(/shortcut-no-report-window:visible=(\d+):minimized=(\d+):enabled=(\d+):foreground=(\d+)(?:_stage_[A-Za-z0-9_]+)?/i);
  if (shortcutWindow) {
    return "ATALHO_V" + shortcutWindow[1] + "_M" + shortcutWindow[2] +
      "_E" + shortcutWindow[3] + "_FG" + shortcutWindow[4];
  }
  const shortcutControls = raw.match(/shortcut-controls-not-found:f=(\d+):b=(\d+):m=(\d+)(?::p=(\d+):h=(\d+):u=(\d+))?(?:_stage_[A-Za-z0-9_]+)?/i);
  if (shortcutControls) {
    return "ATALHO_F" + shortcutControls[1] + "_B" + shortcutControls[2] + "_M" + shortcutControls[3] +
      (shortcutControls[4] !== undefined ? "_P" + shortcutControls[4] + "_H" + shortcutControls[5] + "_U" + shortcutControls[6] : "");
  }
  const shortcutIssue = raw.match(/shortcut-(value-uia-unavailable|value-element-not-found|value-element-type-mismatch|value-pattern-unavailable|value-readonly|value-focus-failed|value-allocation-failed|value-set-failed|value-readback-mismatch|value-set-or-readback-failed|button-uia-unavailable|button-element-not-found|button-element-type-mismatch(?::parent-depth=(\d+))?|button-invoke-pattern-unavailable|button-invoke-failed|button-invoke-or-default-action-failed|target-not-visible|target-not-foreground|target-lost-before-invoke|target-hidden-after-invoke)(?:_stage_[A-Za-z0-9_]+)?/i);
  if (shortcutIssue) {
    const detail = shortcutIssue[1].match(/parent-depth=(\d+)/i);
    return "ATALHO_" + shortcutIssue[1].replace(/parent-depth=\d+/i, "").replace(/-/g, "_").replace(/_+$/,"").toUpperCase() +
      (detail ? "_P" + detail[1] : "");
  }
  const focusDetail = raw.match(/window-not-foreground:exists=(\d+):visible=(\d+):minimized=(\d+):foreground=(\d+):enabled=(\d+):popup=(\d+):popup_visible=(\d+):popup_enabled=(\d+):popup_class=([A-Za-z0-9_#-]+?)(?:_stage_[A-Za-z0-9_]+)?$/i);
  if (focusDetail) {
    return "FOCUS_E" + focusDetail[1] + "_V" + focusDetail[2] +
      "_M" + focusDetail[3] + "_FG" + focusDetail[4] + "_N" + focusDetail[5] +
      "_P" + focusDetail[6] + "_PV" + focusDetail[7] + "_PE" + focusDetail[8] +
      "_C" + focusDetail[9].slice(0,18).toUpperCase();
  }
  const filterDetail = raw.match(/021101-filter-controls-not-found:(filter-fields:[A-Za-z0-9_=:-]+)/i);
  if (filterDetail) {
    const detail = filterDetail[1].replace(/^filter-fields:/i, "")
      .replace(/[^A-Za-z0-9]+/g, "_").replace(/^_+|_+$/g, "").toUpperCase();
    return ("FILTROS_" + detail).slice(0, 75);
  }
  if (/filter-fields|filter-controls-not-found/i.test(raw)) return "FILTROS_NAO_IDENTIFICADOS";
  if (/count-row-not-found/i.test(raw)) return "CONTAGEM_6_NAO_LOCALIZADA";
  if (/visualizar-button|visualizar-not-found/i.test(raw)) return "BOTAO_VISUALIZAR_NAO_LOCALIZADO";
  if (/csv-not-found/i.test(raw)) return "BOTAO_CSV_NAO_LOCALIZADO";
  if (/pdf-not-found/i.test(raw)) return "BOTAO_PDF_NAO_LOCALIZADO";
  const downloadTimeout=raw.match(/021101_(CSV|PDF)_DOWNLOAD_TIMEOUT:\s*([^;]+);\s*hotkey=([^;]+);\s*recent=(\d+);\s*partial=(\d+)/i);
  if(downloadTimeout){
    const format=downloadTimeout[1].toUpperCase();
    const status=downloadTimeout[2].normalize("NFD").replace(/[\u0300-\u036f]/g,"")
      .toUpperCase().replace(/[^A-Z0-9]+/g,"_").replace(/^_+|_+$/g,"").slice(0,16)||"UNKNOWN";
    const hotkey=downloadTimeout[3].toUpperCase().replace(/[^A-Z0-9]+/g,"_").replace(/^_+|_+$/g,"").slice(0,14)||"NONE";
    return "DOWNLOAD_"+format+"_TIMEOUT_"+status+"_"+hotkey+"_N"+downloadTimeout[4]+"_P"+downloadTimeout[5];
  }
  if (/CSV_DOWNLOAD_TIMEOUT/i.test(raw)) return "DOWNLOAD_CSV_TIMEOUT";
  if (/PDF_DOWNLOAD_TIMEOUT/i.test(raw)) return "DOWNLOAD_PDF_TIMEOUT";
  if (/PDF.*(válido|valido)|PDF vazio/i.test(raw)) return "PDF_INVALIDO";
  if (/ENOENT|EACCES|EPERM|access denied|acesso negado/i.test(raw)) return "ACESSO_ARQUIVO_NEGADO";
  return raw.normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toUpperCase().replace(/[^A-Z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 55) || "UNKNOWN";
}

module.exports={inventoryCountErrorCode};
