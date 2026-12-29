-- Atomic B.O. edit for the permanent Portal dos Conferentes bridge.
-- Header changes, item replacement, and CT dirty-queue triggers commit or roll back together.
create or replace function public.bo_update_occurrence_atomic(
  p_id bigint,
  p_editor_id uuid,
  p_expected_revision integer,
  p_expected_status text,
  p_header jsonb,
  p_items jsonb
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  v_old public.bo_occurrences%rowtype;
  v_updated public.bo_occurrences%rowtype;
  v_next_kind text;
  v_next_confront text;
  v_item_count integer;
begin
  if p_id is null or p_editor_id is null
     or p_expected_revision is null or p_expected_revision < 1
     or p_expected_status is null or p_expected_status not in ('pending','returned')
     or jsonb_typeof(p_header) is distinct from 'object'
     or jsonb_typeof(p_items) is distinct from 'array' then
    raise exception 'Parâmetros de edição inválidos.' using errcode='22023';
  end if;

  v_item_count := jsonb_array_length(p_items);
  if v_item_count < 1 or v_item_count > 20 then
    raise exception 'A edição deve conter de 1 a 20 produtos.' using errcode='22023';
  end if;

  select *
    into v_old
    from public.bo_occurrences
   where id = p_id
   for update;

  if not found then
    raise exception 'B.O. não encontrado.' using errcode='P0002';
  end if;

  if v_old.revision is distinct from p_expected_revision
     or v_old.status is distinct from p_expected_status then
    raise exception 'O B.O. foi alterado desde que a edição foi aberta. Atualize o histórico.'
      using errcode='40001';
  end if;

  if v_old.status not in ('pending','returned') then
    raise exception 'Este B.O. não pode mais ser editado.' using errcode='55000';
  end if;

  if v_old.conferencer_id is distinct from p_editor_id then
    if v_old.record_kind <> 'turn_a_confront'
       or v_old.source_occurrence_id is null
       or not exists (
         select 1
           from public.bo_occurrences source
          where source.id = v_old.source_occurrence_id
            and source.conferencer_id = p_editor_id
            and source.record_kind = 'turn_c_origin'
       ) then
      raise exception 'Este B.O. não pertence ao seu acesso.' using errcode='42501';
    end if;
  end if;

  if v_old.record_kind = 'turn_c_origin'
     and v_old.confront_state = 'completed' then
    raise exception 'O B.O. do Turno C já foi confrontado e não pode mais ser alterado.'
      using errcode='55000';
  end if;

  if coalesce(p_header->>'shift','') not in ('A','B','C') then
    raise exception 'Turno inválido.' using errcode='22023';
  end if;

  if v_old.record_kind = 'turn_a_confront'
     and p_header->>'shift' <> 'A' then
    raise exception 'O confronto oficial deve permanecer no Turno A.'
      using errcode='22023';
  end if;

  v_next_kind := case
    when v_old.record_kind = 'turn_a_confront' then 'turn_a_confront'
    when p_header->>'shift' = 'C' then 'turn_c_origin'
    else 'standard'
  end;

  v_next_confront := case
    when v_next_kind <> 'turn_c_origin' then null
    when v_old.record_kind = 'turn_c_origin' then coalesce(v_old.confront_state,'awaiting')
    else 'awaiting'
  end;

  update public.bo_occurrences
     set occurrence_date = (p_header->>'occurrence_date')::date,
         occurrence_time = (p_header->>'occurrence_time')::time,
         shift = case when v_old.record_kind='turn_a_confront' then 'A' else p_header->>'shift' end,
         movement_type = p_header->>'movement_type',
         location = p_header->>'location',
         subject_type = p_header->>'subject_type',
         factory_name = p_header->>'factory_name',
         employee_name = p_header->>'employee_name',
         employee_function = p_header->>'employee_function',
         reason = p_header->>'reason',
         responsibility = p_header->>'responsibility',
         comments = p_header->>'comments',
         interview_report = p_header->>'interview_report',
         status = 'pending',
         record_kind = v_next_kind,
         confront_state = v_next_confront,
         source_occurrence_id = case
           when v_old.record_kind='turn_a_confront' then v_old.source_occurrence_id
           else null
         end,
         revision = v_old.revision + 1,
         validation_comment = null,
         validated_by = null,
         validated_at = null,
         cancelled_at = null,
         updated_at = clock_timestamp()
   where id = p_id
   returning * into v_updated;

  -- The existing guard trigger still blocks edits while an item is reserved
  -- by a pending grouped confrontation. All writes below remain in this transaction.
  delete from public.bo_occurrence_items
   where occurrence_id = p_id;

  insert into public.bo_occurrence_items(
    occurrence_id,line_no,sku_code,sku_name,total_qty,repacked_qty,discarded_qty,
    factor_hecto,factor_hecto_commercial,average_cost,invoice_number,lot_number,expiry_date
  )
  select
    p_id,x.line_no,x.sku_code,x.sku_name,x.total_qty,
    coalesce(x.repacked_qty,0),coalesce(x.discarded_qty,0),
    x.factor_hecto,x.factor_hecto_commercial,x.average_cost,
    x.invoice_number,x.lot_number,x.expiry_date
  from jsonb_to_recordset(p_items) as x(
    line_no smallint,
    sku_code text,
    sku_name text,
    total_qty numeric,
    repacked_qty numeric,
    discarded_qty numeric,
    factor_hecto numeric,
    factor_hecto_commercial numeric,
    average_cost numeric,
    invoice_number text,
    lot_number text,
    expiry_date date
  )
  order by x.line_no;

  return jsonb_build_object(
    'id',v_updated.id,
    'bo_number',v_updated.bo_number,
    'status',v_updated.status,
    'revision',v_updated.revision,
    'submitted_at',v_updated.submitted_at
  );
end;
$function$;

revoke all on function public.bo_update_occurrence_atomic(bigint,uuid,integer,text,jsonb,jsonb)
  from public, anon, authenticated;
grant execute on function public.bo_update_occurrence_atomic(bigint,uuid,integer,text,jsonb,jsonb)
  to service_role;
