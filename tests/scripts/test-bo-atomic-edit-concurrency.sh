#!/usr/bin/env bash
set -euo pipefail

run_pair() {
  local label="$1"
  local sql_first="$2"
  local sql_second="$3"
  local first_log="/tmp/${label}-first.log"
  local second_log="/tmp/${label}-second.log"
  local first_code="/tmp/${label}-first.exit"
  local second_code="/tmp/${label}-second.exit"

  (set +e; psql -X -v ON_ERROR_STOP=1 -c "$sql_first" >"$first_log" 2>&1; code=$?; echo "$code" >"$first_code"; exit 0) &
  local first_pid=$!
  # The first transaction reaches its BEFORE UPDATE trigger while holding FOR UPDATE.
  sleep 0.35
  (set +e; { printf '\\set VERBOSITY verbose\n%s\n' "$sql_second"; } | psql -X -v ON_ERROR_STOP=1 >"$second_log" 2>&1; code=$?; echo "$code" >"$second_code"; exit 0) &
  local second_pid=$!
  wait "$first_pid" || true
  wait "$second_pid" || true

  local a b
  a=$(cat "$first_code")
  b=$(cat "$second_code")
  if [[ "$a" -ne 0 || "$b" -eq 0 ]]; then
    echo "Unexpected concurrent outcomes for $label (first=$a second=$b)"
    cat "$first_log" "$second_log"
    exit 1
  fi
  if ! grep -q "40001" "$second_log"; then
    echo "Second writer did not receive the stale-revision SQLSTATE for $label"
    cat "$second_log"
    exit 1
  fi
  echo "$label: one writer committed; the competing stale writer was rejected (40001)."
}

portal_first="select public.bo_update_occurrence_atomic(190,'00000000-0000-0000-0000-000000000001',1,'pending','{\"occurrence_date\":\"2026-12-29\",\"occurrence_time\":\"11:10\",\"shift\":\"B\",\"movement_type\":\"Entrada\",\"location\":\"Picking\",\"subject_type\":\"Funcionário\",\"employee_name\":\"First\",\"employee_function\":\"Conferente\",\"reason\":\"Falta\",\"responsibility\":\"Conferente\"}','[{\"line_no\":1,\"sku_code\":\"FIRST190\",\"sku_name\":\"First\",\"total_qty\":2}]');"
portal_second="select public.bo_update_occurrence_atomic(190,'00000000-0000-0000-0000-000000000001',1,'pending','{\"occurrence_date\":\"2026-12-29\",\"occurrence_time\":\"11:11\",\"shift\":\"B\",\"movement_type\":\"Entrada\",\"location\":\"Picking\",\"subject_type\":\"Funcionário\",\"employee_name\":\"Second\",\"employee_function\":\"Conferente\",\"reason\":\"Falta\",\"responsibility\":\"Conferente\"}','[{\"line_no\":1,\"sku_code\":\"SECOND190\",\"sku_name\":\"Second\",\"total_qty\":3}]');"
ct_first="select public.ct_ops_bo_update_occurrence_atomic(290,'00000000-0000-0000-0000-000000000001',1,'pending','{\"occurrence_date\":\"2026-12-29\",\"occurrence_time\":\"11:10\",\"shift\":\"B\",\"movement_type\":\"Entrada\",\"location\":\"Picking\",\"subject_type\":\"Funcionário\",\"employee_name\":\"First\",\"employee_function\":\"Conferente\",\"reason\":\"Falta\",\"responsibility\":\"Conferente\"}','[{\"line_no\":1,\"sku_code\":\"FIRST290\",\"sku_name\":\"First\",\"total_qty\":2}]');"
ct_second="select public.ct_ops_bo_update_occurrence_atomic(290,'00000000-0000-0000-0000-000000000001',1,'pending','{\"occurrence_date\":\"2026-12-29\",\"occurrence_time\":\"11:11\",\"shift\":\"B\",\"movement_type\":\"Entrada\",\"location\":\"Picking\",\"subject_type\":\"Funcionário\",\"employee_name\":\"Second\",\"employee_function\":\"Conferente\",\"reason\":\"Falta\",\"responsibility\":\"Conferente\"}','[{\"line_no\":1,\"sku_code\":\"SECOND290\",\"sku_name\":\"Second\",\"total_qty\":3}]');"

run_pair "portal-bo" "$portal_first" "$portal_second"
run_pair "ct-bo" "$ct_first" "$ct_second"

portal_state="$(psql -X -At -v ON_ERROR_STOP=1 -c "select o.revision::text || ':' || i.sku_code from public.bo_occurrences o join public.bo_occurrence_items i on i.occurrence_id=o.id where o.id=190")"
ct_state="$(psql -X -At -v ON_ERROR_STOP=1 -c "select o.revision::text || ':' || i.sku_code from public.ct_ops_bo_occurrences o join public.ct_ops_bo_occurrence_items i on i.occurrence_id=o.id where o.id=290")"
[[ "$portal_state" == "2:FIRST190" ]] || { echo "Portal final state mismatch: $portal_state"; exit 1; }
[[ "$ct_state" == "2:FIRST290" ]] || { echo "CONTROL TOWER final state mismatch: $ct_state"; exit 1; }
echo "Both databases retained the single winning edit and its item snapshot."
