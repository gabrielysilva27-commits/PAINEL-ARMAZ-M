\set ON_ERROR_STOP on

INSERT INTO public.bo_conferencers(id) VALUES ('00000000-0000-0000-0000-000000000001');
INSERT INTO public.ct_ops_bo_conferencers(id) VALUES ('00000000-0000-0000-0000-000000000001');
INSERT INTO public.app_users(id) VALUES ('00000000-0000-0000-0000-000000000099');

-- Minimal production-shaped records for Portal tests.
INSERT INTO public.bo_occurrences(
 id,bo_number,conferencer_id,occurrence_date,occurrence_time,shift,movement_type,location,
 employee_name,employee_function,reason,responsibility,status,revision,subject_type,record_kind,confront_state
) VALUES
 (100,'TEST-PORTAL-100','00000000-0000-0000-0000-000000000001','2026-12-29','08:00','A','Entrada','Picking','Teste','Conferente','Falta','Conferente','pending',1,'Funcionário','standard',NULL),
 (101,'TEST-PORTAL-101','00000000-0000-0000-0000-000000000001','2026-12-29','08:10','B','Entrada','Picking','Teste','Conferente','Falta','Conferente','returned',4,'Funcionário','standard',NULL),
 (102,'TEST-PORTAL-102','00000000-0000-0000-0000-000000000001','2026-12-29','08:20','C','Entrada','Picking','Teste','Conferente','Falta','Conferente','pending',1,'Funcionário','turn_c_origin','completed'),
 (103,'TEST-PORTAL-103','00000000-0000-0000-0000-000000000001','2026-12-29','08:30','C','Entrada','Picking','Teste','Conferente','Falta','Conferente','pending',1,'Funcionário','turn_c_origin','awaiting'),
 (104,'TEST-PORTAL-104','00000000-0000-0000-0000-000000000001','2026-12-29','08:40','A','Entrada','Picking','Teste','Conferente','Falta','Conferente','pending',1,'Funcionário','turn_a_confront','completed');
UPDATE public.bo_occurrences SET source_occurrence_id=103 WHERE id=104;
UPDATE public.bo_occurrences SET validation_comment='Corrigir quantidade',validated_by='00000000-0000-0000-0000-000000000099',validated_at=now() WHERE id=101;
INSERT INTO public.bo_occurrence_items(occurrence_id,line_no,sku_code,sku_name,total_qty,repacked_qty,discarded_qty)
VALUES (100,1,'OLD100','Produto antigo',10,1,1),(101,1,'OLD101','Produto devolvido',5,0,1),(102,1,'OLD102','Produto concluído',5,0,1),(103,1,'OLD103','Produto origem',5,0,1),(104,1,'OLD104','Produto confronto',5,0,1);

-- Matching records for the direct CONTROL TOWER API tests.
INSERT INTO public.ct_ops_bo_occurrences(
 id,bo_number,conferencer_id,occurrence_date,occurrence_time,shift,movement_type,location,
 employee_name,employee_function,reason,responsibility,status,revision,subject_type,record_kind,confront_state
) VALUES
 (200,'TEST-CT-200','00000000-0000-0000-0000-000000000001','2026-12-29','08:00','A','Entrada','Picking','Teste','Conferente','Falta','Conferente','pending',1,'Funcionário','standard',NULL),
 (201,'TEST-CT-201','00000000-0000-0000-0000-000000000001','2026-12-29','08:10','B','Entrada','Picking','Teste','Conferente','Falta','Conferente','returned',4,'Funcionário','standard',NULL),
 (202,'TEST-CT-202','00000000-0000-0000-0000-000000000001','2026-12-29','08:20','C','Entrada','Picking','Teste','Conferente','Falta','Conferente','pending',1,'Funcionário','turn_c_origin','completed'),
 (203,'TEST-CT-203','00000000-0000-0000-0000-000000000001','2026-12-29','08:30','C','Entrada','Picking','Teste','Conferente','Falta','Conferente','pending',1,'Funcionário','turn_c_origin','awaiting'),
 (204,'TEST-CT-204','00000000-0000-0000-0000-000000000001','2026-12-29','08:40','A','Entrada','Picking','Teste','Conferente','Falta','Conferente','pending',1,'Funcionário','turn_a_confront','completed');
UPDATE public.ct_ops_bo_occurrences SET source_occurrence_id=203 WHERE id=204;
UPDATE public.ct_ops_bo_occurrences SET validation_comment='Corrigir quantidade',validated_by='00000000-0000-0000-0000-000000000099',validated_by_name='Teste',validated_at=now() WHERE id=201;
INSERT INTO public.ct_ops_bo_occurrence_items(occurrence_id,line_no,sku_code,sku_name,total_qty,repacked_qty,discarded_qty)
VALUES (200,1,'OLD200','Produto antigo',10,1,1),(201,1,'OLD201','Produto devolvido',5,0,1),(202,1,'OLD202','Produto concluído',5,0,1),(203,1,'OLD203','Produto origem',5,0,1),(204,1,'OLD204','Produto confronto',5,0,1);

CREATE FUNCTION public.test_assert(ok boolean, message text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF NOT coalesce(ok,false) THEN RAISE EXCEPTION 'ASSERTION FAILED: %',message; END IF; END $$;

DO $$
DECLARE result jsonb; got record; old_event_count bigint;
BEGIN
  -- 1. Normal Portal edit: header, lines and source-sync triggers commit together.
  result:=public.bo_update_occurrence_atomic(
    100,'00000000-0000-0000-0000-000000000001',1,'pending',
    '{"occurrence_date":"2026-12-29","occurrence_time":"09:00","shift":"B","movement_type":"Saída","location":"Repack","subject_type":"Funcionário","employee_name":"Teste atualizado","employee_function":"Conferente","reason":"Avaria","responsibility":"SVA","comments":"edição confirmada"}',
    '[{"line_no":1,"sku_code":"NEW100","sku_name":"Produto atualizado","total_qty":8,"repacked_qty":1,"discarded_qty":2,"factor_hecto":1.25,"factor_hecto_commercial":1.10,"average_cost":4.50,"invoice_number":"NF-1","lot_number":"L-1","expiry_date":"2027-01-15"}]'
  );
  PERFORM public.test_assert((result->>'revision')::int=2,'Portal edit returns revision 2');
  SELECT * INTO got FROM public.bo_occurrences WHERE id=100;
  PERFORM public.test_assert(got.comments='edição confirmada' AND got.shift='B' AND got.status='pending','Portal header committed');
  SELECT * INTO got FROM public.bo_occurrence_items WHERE occurrence_id=100;
  PERFORM public.test_assert(got.sku_code='NEW100' AND got.total_qty=8 AND got.factor_hecto=1.25,'Portal item replacement committed');
  SELECT count(*) INTO old_event_count FROM public.test_portal_sync_events WHERE row_id=100;
  PERFORM public.test_assert(old_event_count>=3,'Portal sync triggers ran within the edit transaction');

  -- 2. Stale revision must not overwrite the new state.
  BEGIN
    PERFORM public.bo_update_occurrence_atomic(
      100,'00000000-0000-0000-0000-000000000001',1,'pending',
      '{"occurrence_date":"2026-12-29","occurrence_time":"09:30","shift":"B","movement_type":"Entrada","location":"Picking","subject_type":"Funcionário","employee_name":"Stale","employee_function":"Conferente","reason":"Falta","responsibility":"Conferente"}',
      '[{"line_no":1,"sku_code":"STALE","sku_name":"Stale","total_qty":2}]'
    );
    RAISE EXCEPTION 'Expected stale revision rejection';
  EXCEPTION WHEN SQLSTATE '40001' THEN NULL;
  END;
  PERFORM public.test_assert((SELECT revision=2 AND comments='edição confirmada' FROM public.bo_occurrences WHERE id=100),'Stale Portal edit left row untouched');

  -- 3. Item check failure must roll back the header, deletion, new item and sync queue.
  SELECT count(*) INTO old_event_count FROM public.test_portal_sync_events WHERE row_id=100;
  BEGIN
    PERFORM public.bo_update_occurrence_atomic(
      100,'00000000-0000-0000-0000-000000000001',2,'pending',
      '{"occurrence_date":"2026-12-29","occurrence_time":"10:00","shift":"B","movement_type":"Entrada","location":"Picking","subject_type":"Funcionário","employee_name":"Rollback","employee_function":"Conferente","reason":"Falta","responsibility":"Conferente","comments":"não pode persistir"}',
      '[{"line_no":21,"sku_code":"BAD","sku_name":"Bad","total_qty":2}]'
    );
    RAISE EXCEPTION 'Expected item constraint failure';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  PERFORM public.test_assert((SELECT revision=2 AND comments='edição confirmada' FROM public.bo_occurrences WHERE id=100),'Portal header rolled back after item failure');
  PERFORM public.test_assert((SELECT count(*)=1 AND min(sku_code)='NEW100' FROM public.bo_occurrence_items WHERE occurrence_id=100),'Portal old item state restored by transaction rollback');
  PERFORM public.test_assert((SELECT count(*)=old_event_count FROM public.test_portal_sync_events WHERE row_id=100),'Portal sync queue events rolled back too');

  -- 4. Pending grouped-confrontation guard must still block the edit.
  INSERT INTO public.bo_confront_lists(id,status) VALUES ('10000000-0000-0000-0000-000000000001','pending');
  INSERT INTO public.bo_confront_list_sources(list_id,source_id) VALUES ('10000000-0000-0000-0000-000000000001',100);
  DECLARE blocked boolean := false;
  BEGIN
    BEGIN
      PERFORM public.bo_update_occurrence_atomic(
        100,'00000000-0000-0000-0000-000000000001',2,'pending',
        '{"occurrence_date":"2026-12-29","occurrence_time":"10:00","shift":"B","movement_type":"Entrada","location":"Picking","subject_type":"Funcionário","employee_name":"Blocked","employee_function":"Conferente","reason":"Falta","responsibility":"Conferente"}',
        '[{"line_no":1,"sku_code":"BLOCKED","sku_name":"Blocked","total_qty":2}]'
      );
    EXCEPTION WHEN raise_exception THEN blocked := true;
    END;
    PERFORM public.test_assert(blocked,'Portal pending grouped-confrontation guard rejected edit');
  END;
  PERFORM public.test_assert((SELECT revision=2 AND comments='edição confirmada' FROM public.bo_occurrences WHERE id=100),'Portal grouped guard preserved current row');

  -- 5. Returned rows may be edited and must return to pending, clearing validation metadata.
  result:=public.bo_update_occurrence_atomic(
    101,'00000000-0000-0000-0000-000000000001',4,'returned',
    '{"occurrence_date":"2026-12-29","occurrence_time":"09:40","shift":"B","movement_type":"Entrada","location":"Picking","subject_type":"Funcionário","employee_name":"Retornado","employee_function":"Conferente","reason":"Falta","responsibility":"Conferente","comments":"corrigido"}',
    '[{"line_no":1,"sku_code":"FIX101","sku_name":"Item corrigido","total_qty":4}]'
  );
  PERFORM public.test_assert((SELECT status='pending' AND revision=5 AND validation_comment IS NULL AND validated_by IS NULL AND validated_at IS NULL FROM public.bo_occurrences WHERE id=101),'Portal returned edit resets validation');

  -- 6. Completed Turno C source remains uneditable.
  BEGIN
    PERFORM public.bo_update_occurrence_atomic(
      102,'00000000-0000-0000-0000-000000000001',1,'pending',
      '{"occurrence_date":"2026-12-29","occurrence_time":"09:50","shift":"C","movement_type":"Entrada","location":"Picking","subject_type":"Funcionário","employee_name":"Confrontado","employee_function":"Conferente","reason":"Falta","responsibility":"Conferente"}',
      '[{"line_no":1,"sku_code":"NOPE102","sku_name":"Nope","total_qty":2}]'
    );
    RAISE EXCEPTION 'Expected completed Turno C rejection';
  EXCEPTION WHEN SQLSTATE '55000' THEN NULL;
  END;
  PERFORM public.test_assert((SELECT revision=1 AND confront_state='completed' FROM public.bo_occurrences WHERE id=102),'Completed Turno C unchanged');

  -- 7. Turno A confrontation cannot move to another shift.
  BEGIN
    PERFORM public.bo_update_occurrence_atomic(
      104,'00000000-0000-0000-0000-000000000001',1,'pending',
      '{"occurrence_date":"2026-12-29","occurrence_time":"10:00","shift":"B","movement_type":"Entrada","location":"Picking","subject_type":"Funcionário","employee_name":"Confronto","employee_function":"Conferente","reason":"Falta","responsibility":"Conferente"}',
      '[{"line_no":1,"sku_code":"NOPE104","sku_name":"Nope","total_qty":2}]'
    );
    RAISE EXCEPTION 'Expected Turno A shift invariant';
  EXCEPTION WHEN SQLSTATE '22023' THEN NULL;
  END;
  PERFORM public.test_assert((SELECT revision=1 AND shift='A' FROM public.bo_occurrences WHERE id=104),'Turno A invariant preserved');

  PERFORM public.test_assert(has_function_privilege('anon','public.bo_update_occurrence_atomic(bigint,uuid,integer,text,jsonb,jsonb)','EXECUTE')=false,'Portal RPC not executable by anon');
  PERFORM public.test_assert(has_function_privilege('authenticated','public.bo_update_occurrence_atomic(bigint,uuid,integer,text,jsonb,jsonb)','EXECUTE')=false,'Portal RPC not executable by authenticated');
  PERFORM public.test_assert(has_function_privilege('service_role','public.bo_update_occurrence_atomic(bigint,uuid,integer,text,jsonb,jsonb)','EXECUTE')=true,'Portal RPC executable by service_role');
END $$;

DO $$
DECLARE result jsonb; got record;
BEGIN
  result:=public.ct_ops_bo_update_occurrence_atomic(
    200,'00000000-0000-0000-0000-000000000001',1,'pending',
    '{"occurrence_date":"2026-12-29","occurrence_time":"09:00","shift":"B","movement_type":"Saída","location":"Repack","subject_type":"Funcionário","employee_name":"Teste atualizado","employee_function":"Conferente","reason":"Avaria","responsibility":"SVA","comments":"edição confirmada CT"}',
    '[{"line_no":1,"sku_code":"NEW200","sku_name":"Produto atualizado CT","total_qty":8,"repacked_qty":1,"discarded_qty":2,"factor_hecto":1.25,"factor_hecto_commercial":1.10,"average_cost":4.50,"invoice_number":"NF-2","lot_number":"L-2","expiry_date":"2027-01-15"}]'
  );
  PERFORM public.test_assert((result->>'revision')::int=2,'CT edit returns revision 2');
  SELECT * INTO got FROM public.ct_ops_bo_occurrences WHERE id=200;
  PERFORM public.test_assert(got.comments='edição confirmada CT' AND got.shift='B' AND got.status='pending','CT header committed');
  SELECT * INTO got FROM public.ct_ops_bo_occurrence_items WHERE occurrence_id=200;
  PERFORM public.test_assert(got.sku_code='NEW200' AND got.total_qty=8 AND got.factor_hecto=1.25,'CT item replacement committed');

  BEGIN
    PERFORM public.ct_ops_bo_update_occurrence_atomic(
      200,'00000000-0000-0000-0000-000000000001',1,'pending',
      '{"occurrence_date":"2026-12-29","occurrence_time":"09:30","shift":"B","movement_type":"Entrada","location":"Picking","subject_type":"Funcionário","employee_name":"Stale","employee_function":"Conferente","reason":"Falta","responsibility":"Conferente"}',
      '[{"line_no":1,"sku_code":"STALE","sku_name":"Stale","total_qty":2}]'
    );
    RAISE EXCEPTION 'Expected CT stale revision rejection';
  EXCEPTION WHEN SQLSTATE '40001' THEN NULL;
  END;
  PERFORM public.test_assert((SELECT revision=2 AND comments='edição confirmada CT' FROM public.ct_ops_bo_occurrences WHERE id=200),'CT stale edit left row untouched');

  BEGIN
    PERFORM public.ct_ops_bo_update_occurrence_atomic(
      200,'00000000-0000-0000-0000-000000000001',2,'pending',
      '{"occurrence_date":"2026-12-29","occurrence_time":"10:00","shift":"B","movement_type":"Entrada","location":"Picking","subject_type":"Funcionário","employee_name":"Rollback","employee_function":"Conferente","reason":"Falta","responsibility":"Conferente","comments":"não pode persistir"}',
      '[{"line_no":21,"sku_code":"BAD","sku_name":"Bad","total_qty":2}]'
    );
    RAISE EXCEPTION 'Expected CT item constraint failure';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  PERFORM public.test_assert((SELECT revision=2 AND comments='edição confirmada CT' FROM public.ct_ops_bo_occurrences WHERE id=200),'CT header rolled back after item failure');
  PERFORM public.test_assert((SELECT count(*)=1 AND min(sku_code)='NEW200' FROM public.ct_ops_bo_occurrence_items WHERE occurrence_id=200),'CT item state rolled back');

  INSERT INTO public.ct_ops_bo_confront_lists(id,status) VALUES ('20000000-0000-0000-0000-000000000001','pending');
  INSERT INTO public.ct_ops_bo_confront_list_sources(list_id,source_id) VALUES ('20000000-0000-0000-0000-000000000001',200);
  DECLARE blocked boolean := false;
  BEGIN
    BEGIN
      PERFORM public.ct_ops_bo_update_occurrence_atomic(
        200,'00000000-0000-0000-0000-000000000001',2,'pending',
        '{"occurrence_date":"2026-12-29","occurrence_time":"10:00","shift":"B","movement_type":"Entrada","location":"Picking","subject_type":"Funcionário","employee_name":"Blocked","employee_function":"Conferente","reason":"Falta","responsibility":"Conferente"}',
        '[{"line_no":1,"sku_code":"BLOCKED","sku_name":"Blocked","total_qty":2}]'
      );
    EXCEPTION WHEN raise_exception THEN blocked := true;
    END;
    PERFORM public.test_assert(blocked,'CT pending grouped-confrontation guard rejected edit');
  END;
  PERFORM public.test_assert((SELECT revision=2 AND comments='edição confirmada CT' FROM public.ct_ops_bo_occurrences WHERE id=200),'CT grouped guard preserved current row');

  result:=public.ct_ops_bo_update_occurrence_atomic(
    201,'00000000-0000-0000-0000-000000000001',4,'returned',
    '{"occurrence_date":"2026-12-29","occurrence_time":"09:40","shift":"B","movement_type":"Entrada","location":"Picking","subject_type":"Funcionário","employee_name":"Retornado","employee_function":"Conferente","reason":"Falta","responsibility":"Conferente","comments":"corrigido CT"}',
    '[{"line_no":1,"sku_code":"FIX201","sku_name":"Item corrigido","total_qty":4}]'
  );
  PERFORM public.test_assert((SELECT status='pending' AND revision=5 AND validation_comment IS NULL AND validated_by IS NULL AND validated_at IS NULL AND validated_by_name IS NULL FROM public.ct_ops_bo_occurrences WHERE id=201),'CT returned edit resets validation');

  BEGIN
    PERFORM public.ct_ops_bo_update_occurrence_atomic(
      202,'00000000-0000-0000-0000-000000000001',1,'pending',
      '{"occurrence_date":"2026-12-29","occurrence_time":"09:50","shift":"C","movement_type":"Entrada","location":"Picking","subject_type":"Funcionário","employee_name":"Confrontado","employee_function":"Conferente","reason":"Falta","responsibility":"Conferente"}',
      '[{"line_no":1,"sku_code":"NOPE202","sku_name":"Nope","total_qty":2}]'
    );
    RAISE EXCEPTION 'Expected CT completed Turno C rejection';
  EXCEPTION WHEN SQLSTATE '55000' THEN NULL;
  END;
  PERFORM public.test_assert((SELECT revision=1 AND confront_state='completed' FROM public.ct_ops_bo_occurrences WHERE id=202),'CT completed Turno C unchanged');

  BEGIN
    PERFORM public.ct_ops_bo_update_occurrence_atomic(
      204,'00000000-0000-0000-0000-000000000001',1,'pending',
      '{"occurrence_date":"2026-12-29","occurrence_time":"10:00","shift":"B","movement_type":"Entrada","location":"Picking","subject_type":"Funcionário","employee_name":"Confronto","employee_function":"Conferente","reason":"Falta","responsibility":"Conferente"}',
      '[{"line_no":1,"sku_code":"NOPE204","sku_name":"Nope","total_qty":2}]'
    );
    RAISE EXCEPTION 'Expected CT Turno A shift invariant';
  EXCEPTION WHEN SQLSTATE '22023' THEN NULL;
  END;
  PERFORM public.test_assert((SELECT revision=1 AND shift='A' FROM public.ct_ops_bo_occurrences WHERE id=204),'CT Turno A invariant preserved');

  PERFORM public.test_assert(has_function_privilege('anon','public.ct_ops_bo_update_occurrence_atomic(bigint,uuid,integer,text,jsonb,jsonb)','EXECUTE')=false,'CT RPC not executable by anon');
  PERFORM public.test_assert(has_function_privilege('authenticated','public.ct_ops_bo_update_occurrence_atomic(bigint,uuid,integer,text,jsonb,jsonb)','EXECUTE')=false,'CT RPC not executable by authenticated');
  PERFORM public.test_assert(has_function_privilege('service_role','public.ct_ops_bo_update_occurrence_atomic(bigint,uuid,integer,text,jsonb,jsonb)','EXECUTE')=true,'CT RPC executable by service_role');
END $$;

SELECT 'Portal + CONTROL TOWER atomic edit integration tests passed' AS result;
