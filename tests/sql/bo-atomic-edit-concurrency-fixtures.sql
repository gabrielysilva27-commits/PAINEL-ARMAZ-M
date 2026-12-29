-- Add isolated rows and a delay trigger to force a real lock wait between two sessions.
INSERT INTO public.bo_occurrences(
 id,bo_number,conferencer_id,occurrence_date,occurrence_time,shift,movement_type,location,
 employee_name,employee_function,reason,responsibility,status,revision
) VALUES (190,'TEST-PORTAL-CONCURRENT','00000000-0000-0000-0000-000000000001','2026-12-29','11:00','A','Entrada','Picking','Teste','Conferente','Falta','Conferente','pending',1);
INSERT INTO public.bo_occurrence_items(occurrence_id,line_no,sku_code,sku_name,total_qty) VALUES (190,1,'OLD190','Old concurrent',1);

INSERT INTO public.ct_ops_bo_occurrences(
 id,bo_number,conferencer_id,occurrence_date,occurrence_time,shift,movement_type,location,
 employee_name,employee_function,reason,responsibility,status,revision
) VALUES (290,'TEST-CT-CONCURRENT','00000000-0000-0000-0000-000000000001','2026-12-29','11:00','A','Entrada','Picking','Teste','Conferente','Falta','Conferente','pending',1);
INSERT INTO public.ct_ops_bo_occurrence_items(occurrence_id,line_no,sku_code,sku_name,total_qty) VALUES (290,1,'OLD290','Old concurrent',1);

CREATE FUNCTION public.test_delay_portal_b_o_edit() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.id=190 AND NEW.revision=OLD.revision+1 THEN PERFORM pg_sleep(2); END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER test_delay_portal_b_o_edit BEFORE UPDATE ON public.bo_occurrences
FOR EACH ROW EXECUTE FUNCTION public.test_delay_portal_b_o_edit();

CREATE FUNCTION public.test_delay_ct_b_o_edit() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.id=290 AND NEW.revision=OLD.revision+1 THEN PERFORM pg_sleep(2); END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER test_delay_ct_b_o_edit BEFORE UPDATE ON public.ct_ops_bo_occurrences
FOR EACH ROW EXECUTE FUNCTION public.test_delay_ct_b_o_edit();
