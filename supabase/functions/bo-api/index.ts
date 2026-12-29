import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import {submitGrouped,resolveGrouped} from "./group-confront.mjs";
import { createPinRecord, verifyPinRecord, validPinInput } from "./pin-crypto.mjs";
import { createClient } from "jsr:@supabase/supabase-js@2.57.4";
import {
  LOCATIONS, MOVEMENT_TYPES, REASONS, RESPONSIBILITIES, SHIFTS,
  cleanText, isValidator, normalizeCode, normalizeMatch, validateOccurrenceInput, weekOfMonth,
} from "./bo-core.mjs";

const db=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,{auth:{persistSession:false}});
const PUBLIC_ORIGIN="https://painel-armaz-m.gabrielysilva27.workers.dev";
const PIN_SESSION_HOURS=8;
const MAX_PIN_ATTEMPTS=5;
const LOCK_MINUTES=15;

function responseHeaders(req:Request){
  const origin=req.headers.get("origin");
  const allowed=origin===PUBLIC_ORIGIN||origin?.startsWith("http://localhost:")||origin?.startsWith("http://127.0.0.1:")?origin:PUBLIC_ORIGIN;
  return {
    "Access-Control-Allow-Origin":allowed,
    "Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type, x-session-token, x-bo-token",
    "Access-Control-Allow-Methods":"POST, OPTIONS",
    "Content-Type":"application/json; charset=utf-8",
    "Cache-Control":"no-store",
    "Vary":"Origin",
    "X-Content-Type-Options":"nosniff",
  };
}
const json=(req:Request,body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:responseHeaders(req)});

function b64url(bytes:Uint8Array){let s="";for(const b of bytes)s+=String.fromCharCode(b);return btoa(s).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/g,"");}
function randomToken(size=32){return b64url(crypto.getRandomValues(new Uint8Array(size)));}
async function sha256(text:string){return b64url(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(text))));}

async function recordShadowRead(module:string,sourceAction:string,principal:any,params:any,legacyResult:any){
 try{
  const {data:secret,error}=await db.rpc("ct_sync_get_secret",{p_name:"control_tower_sync_hmac"});
  if(error||!secret)throw new Error("Chave de assinatura indisponível.");
  const payload={
   request_id:crypto.randomUUID(),module,source_action:sourceAction,principal,
   params:params&&typeof params==="object"?params:{},legacy_result:legacyResult,
   observed_at:new Date().toISOString(),
   filter_summary:{from:params?.from||null,to:params?.to||null,status:params?.status||null,batch_id:params?.batch_id||null}
  };
  const raw=JSON.stringify(payload);
  const bytes=new TextEncoder().encode(raw);
  if(bytes.length>3_600_000)throw new Error("Resultado acima do limite de comparação.");
  let binary="";for(const b of bytes)binary+=String.fromCharCode(b);
  const payloadB64=btoa(binary),timestamp=Math.floor(Date.now()/1000);
  const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(String(secret)),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
  const sigBytes=new Uint8Array(await crypto.subtle.sign("HMAC",key,new TextEncoder().encode(String(timestamp)+"."+payloadB64)));
  const signature=[...sigBytes].map(x=>x.toString(16).padStart(2,"0")).join("");
  const response=await fetch("https://fixiaftyvsrwdaxszina.supabase.co/functions/v1/control-tower-operational-api",{
   method:"POST",
   headers:{"Content-Type":"application/json","x-ct-sync-timestamp":String(timestamp),"x-ct-sync-signature":signature},
   body:JSON.stringify({action:"shadow_read_internal",payload_b64:payloadB64}),
   signal:AbortSignal.timeout(4000)
  });
  const result=await response.json().catch(()=>({}));
  if(!response.ok||result?.ok!==true)console.warn("CT_SHADOW_READ_NOT_RECORDED",{module,sourceAction,status:response.status,reason:String(result?.error||"Resposta inválida").slice(0,160)});
  else console.info("CT_SHADOW_READ_RECORDED",{module,sourceAction,matched:result.matched,legacy_count:result.legacy_count,shadow_count:result.shadow_count,difference_count:result.difference_count});
 }catch(error:any){
  console.warn("CT_SHADOW_READ_FAILED",{module,sourceAction,error:String(error?.message||error).slice(0,180)});
 }
}

function scheduleShadowRead(module:string,sourceAction:string,principal:any,params:any,legacyResult:any){
 try{EdgeRuntime.waitUntil(recordShadowRead(module,sourceAction,principal,params,legacyResult));}
 catch(error:any){console.warn("CT_SHADOW_READ_SCHEDULE_FAILED",{module,sourceAction,error:String(error?.message||error).slice(0,180)});}
}

const pinRecord=createPinRecord;

async function readBody(req:Request){
  const declared=Number(req.headers.get("content-length")||0);if(declared>250000)throw new Error("Solicitação muito grande.");
  const text=await req.text();if(text.length>250000)throw new Error("Solicitação muito grande.");
  const body=JSON.parse(text||"{}");if(!body||typeof body!=="object"||Array.isArray(body))throw new Error("Solicitação inválida.");return body;
}

async function requireAppUser(req:Request){
  const token=req.headers.get("x-session-token")||"";if(!token)return null;
  const {data:session}=await db.from("app_sessions").select("user_id,expires_at").eq("token_hash",await sha256(token)).gt("expires_at",new Date().toISOString()).maybeSingle();
  if(!session)return null;
  const {data:user}=await db.from("app_users").select("id,username,display_name,role,active").eq("id",session.user_id).eq("active",true).maybeSingle();
  return user||null;
}

async function requireBoSession(req:Request){
  const token=req.headers.get("x-bo-token")||"";if(!token)return null;
  const {data:session}=await db.from("bo_conferencer_sessions").select("id,conferencer_id,expires_at").eq("token_hash",await sha256(token)).gt("expires_at",new Date().toISOString()).maybeSingle();
  if(!session)return null;
  const {data:conferencer}=await db.from("bo_conferencers").select("id,display_name,active").eq("id",session.conferencer_id).eq("active",true).maybeSingle();
  return conferencer?{...conferencer,session_id:session.id}:null;
}

function randomPin(){const value=crypto.getRandomValues(new Uint32Array(1))[0];return String(100000+(value%900000));}
function boNumber(date:string){return `BO-${date.replace(/-/g,"")}-${randomToken(5).replace(/[^A-Z0-9]/gi,"").slice(0,6).toUpperCase().padEnd(6,"X")}`;}
function safeSearch(value:unknown,max=80){return cleanText(value,max).replace(/[%_*,()]/g," ").replace(/\s+/g," ").trim();}
function situationFromReason(reason:string){
  const r=normalizeMatch(reason);
  if(r==="falta")return "Falta";
  if(r==="vencido")return "Validade";
  if(r==="consumo interno")return "Consumo";
  if(r.startsWith("quebra ao "))return "Quebra";
  if(r.includes("liq pela metade")||r.includes("sem tampa"))return "Liq. pela metade";
  if(r==="descarte repack")return "Descarte";
  return "Avariada";
}

async function catalogForCodes(codes:string[]){
  const unique=[...new Set(codes.map(normalizeCode))];
  const {data,error}=await db.from("product_catalog").select("sku_code,sku_name,factor_hecto,factor_hecto_commercial,average_cost").in("sku_code",unique);
  if(error)throw error;
  const byCode=new Map((data||[]).map((row:any)=>[String(row.sku_code),row]));
  const missing=unique.filter(code=>!byCode.has(code));
  if(missing.length)throw new Error(`Código não encontrado no 01.11: ${missing.join(", ")}.`);
  return byCode;
}

function itemRecords(occurrenceId:number,input:any,catalog:Map<string,any>){
  return input.items.map((item:any,index:number)=>{const product=catalog.get(item.sku_code);return{
    occurrence_id:occurrenceId,line_no:index+1,sku_code:item.sku_code,sku_name:String(product.sku_name||""),
    total_qty:item.total_qty,repacked_qty:item.repacked_qty,discarded_qty:item.discarded_qty,
    factor_hecto:product.factor_hecto==null?null:Number(product.factor_hecto),
    factor_hecto_commercial:product.factor_hecto_commercial==null?null:Number(product.factor_hecto_commercial),
    average_cost:product.average_cost==null?null:Number(product.average_cost),
    invoice_number:item.invoice_number,lot_number:item.lot_number,expiry_date:item.expiry_date,
  };});
}

async function createOccurrence(conferencer:any,body:any){
  const input=validateOccurrenceInput(body?.occurrence);
  const catalog=await catalogForCodes(input.items.map((x:any)=>x.sku_code));
  const header={
    bo_number:boNumber(input.occurrence_date),conferencer_id:conferencer.id,
    occurrence_date:input.occurrence_date,occurrence_time:input.occurrence_time,shift:input.shift,
    movement_type:input.movement_type,location:input.location,subject_type:input.subject_type,factory_name:input.factory_name,
    employee_name:input.employee_name,employee_function:input.employee_function,reason:input.reason,responsibility:input.responsibility,
    comments:input.comments,interview_report:input.interview_report,status:"pending",
    record_kind:input.shift==="C"?"turn_c_origin":"standard",
    confront_state:input.shift==="C"?"awaiting":null,
    source_occurrence_id:null,
    updated_at:new Date().toISOString(),
  };
  const {data:created,error}=await db.from("bo_occurrences").insert(header).select("id,bo_number,status,submitted_at").single();
  if(error)throw error;
  const {error:itemError}=await db.from("bo_occurrence_items").insert(itemRecords(Number(created.id),input,catalog));
  if(itemError){await db.from("bo_occurrences").delete().eq("id",created.id);throw itemError;}
  return created;
}

const occurrenceSelect="id,bo_number,occurrence_date,occurrence_time,shift,movement_type,location,subject_type,factory_name,employee_name,employee_function,reason,responsibility,comments,interview_report,status,revision,validation_comment,validated_at,cancelled_at,submitted_at,updated_at,record_kind,source_occurrence_id,confront_state,conferencer:bo_conferencers(display_name),validator:app_users(display_name,username),items:bo_occurrence_items(id,line_no,sku_code,sku_name,total_qty,repacked_qty,discarded_qty,factor_hecto,factor_hecto_commercial,average_cost,invoice_number,lot_number,expiry_date)";

async function hydrateSources(rows:any[]){
  const ids=[...new Set((rows||[]).map((r:any)=>Number(r.source_occurrence_id)).filter((id:number)=>Number.isInteger(id)&&id>0))];
  if(!ids.length)return rows||[];
  const {data,error}=await db.from("bo_occurrences").select("id,bo_number,shift,record_kind,confront_state,status,occurrence_date").in("id",ids);
  if(error)throw error;
  const byId=new Map((data||[]).map((r:any)=>[Number(r.id),r]));
  return (rows||[]).map((r:any)=>({...r,source:r.source_occurrence_id?byId.get(Number(r.source_occurrence_id))||null:null}));
}

async function hydrateOfficials(rows:any[]){
  const sourceIds=[...new Set((rows||[]).filter((r:any)=>r.record_kind==="turn_c_origin").map((r:any)=>Number(r.id)).filter((id:number)=>Number.isInteger(id)&&id>0))];
  if(!sourceIds.length)return rows||[];
  const {data,error}=await db.from("bo_occurrences")
    .select(occurrenceSelect)
    .in("source_occurrence_id",sourceIds)
    .eq("record_kind","turn_a_confront")
    .order("id",{ascending:false});
  if(error)throw error;
  const bySource=new Map<number,any>();
  for(const official of data||[]){
    const sourceId=Number(official.source_occurrence_id),current=bySource.get(sourceId);
    if(!current||(current.status==="cancelled"&&official.status!=="cancelled"))bySource.set(sourceId,official);
  }
  return (rows||[]).map((r:any)=>({...r,official:r.record_kind==="turn_c_origin"?bySource.get(Number(r.id))||null:null}));
}

async function myOccurrences(conferencer:any){
  const {data,error}=await db.from("bo_occurrences").select(occurrenceSelect).eq("conferencer_id",conferencer.id).order("submitted_at",{ascending:false}).limit(100);
  if(error)throw error;
  const reserved=await db.from("bo_confront_list_sources").select("source_id");if(reserved.error)throw reserved.error;
  const excluded=new Set((reserved.data||[]).map((x:any)=>Number(x.source_id)));
  const ownRows=(data||[]).filter((x:any)=>!excluded.has(Number(x.id)));
  // Quando o B.O. do Turno C é confrontado pelo Turno A, a ocorrência oficial
  // fica vinculada ao PIN do conferente do Turno A. Se ela for devolvida,
  // também precisa aparecer para o responsável pelo B.O. de origem.
  const sourceIds=ownRows.filter((x:any)=>x.record_kind==="turn_c_origin").map((x:any)=>Number(x.id));
  let returnedOfficials:any[]=[];
  if(sourceIds.length){
    const {data:officials,error:officialError}=await db.from("bo_occurrences")
      .select(occurrenceSelect)
      .in("source_occurrence_id",sourceIds)
      .eq("record_kind","turn_a_confront")
      .in("status",["pending","returned"])
      .order("submitted_at",{ascending:false});
    if(officialError)throw officialError;
    returnedOfficials=(officials||[]).map((x:any)=>({...x,returned_for_source_owner:true}));
  }
  const [own,linked]=await Promise.all([hydrateSources(ownRows),hydrateSources(returnedOfficials)]);
  return [...own,...linked].sort((a:any,b:any)=>String(b.submitted_at||"").localeCompare(String(a.submitted_at||"")));
}
async function confrontQueue(){
  const {data,error}=await db.from("bo_occurrences")
    .select(occurrenceSelect)
    .eq("record_kind","turn_c_origin")
    .eq("confront_state","awaiting")
    .neq("status","cancelled")
    .order("occurrence_date",{ascending:true})
    .order("id",{ascending:true})
    .limit(200);
  if(error)throw error;
  const reserved=await db.from("bo_confront_list_sources").select("source_id");if(reserved.error)throw reserved.error;
  const excluded=new Set((reserved.data||[]).map((x:any)=>Number(x.source_id)));
  return await hydrateSources((data||[]).filter((x:any)=>!excluded.has(Number(x.id))));
}

async function createConfrontation(conferencer:any,body:any){
  const sourceId=Number(body?.source_id);if(!Number.isInteger(sourceId)||sourceId<=0)throw new Error("B.O. de origem inválido.");
  const {data:source,error:se}=await db.from("bo_occurrences")
    .select("*,items:bo_occurrence_items(*)")
    .eq("id",sourceId).eq("record_kind","turn_c_origin").neq("status","cancelled").maybeSingle();
  if(se)throw se;if(!source)throw new Error("B.O. do Turno C não encontrado.");
  if(source.confront_state==="completed")throw new Error("Este B.O. do Turno C já possui confronto do Turno A.");

  const input=validateOccurrenceInput(body?.occurrence);
  if(input.shift!=="A")throw new Error("O confronto oficial deve ser registrado pelo Turno A.");
  const catalog=await catalogForCodes(input.items.map((x:any)=>x.sku_code));
  const {data:existing,error:ee}=await db.from("bo_occurrences").select("id,bo_number,status")
    .eq("source_occurrence_id",sourceId).eq("record_kind","turn_a_confront").neq("status","cancelled").maybeSingle();
  if(ee)throw ee;if(existing)throw new Error("Este B.O. já possui confronto ativo: "+existing.bo_number+".");

  const header={
    bo_number:boNumber(input.occurrence_date),conferencer_id:conferencer.id,
    occurrence_date:input.occurrence_date,occurrence_time:input.occurrence_time,shift:"A",
    movement_type:input.movement_type,location:input.location,subject_type:input.subject_type,factory_name:input.factory_name,
    employee_name:input.employee_name,employee_function:input.employee_function,reason:input.reason,responsibility:input.responsibility,
    comments:input.comments,interview_report:input.interview_report,status:"pending",
    record_kind:"turn_a_confront",source_occurrence_id:sourceId,confront_state:null,updated_at:new Date().toISOString(),
  };
  const {data:created,error}=await db.from("bo_occurrences").insert(header).select("id,bo_number,status,submitted_at,record_kind,source_occurrence_id").single();
  if(error){
    if(error.code==="23505")throw new Error("Este B.O. do Turno C já foi assumido para confronto.");
    throw error;
  }
  const {error:itemError}=await db.from("bo_occurrence_items").insert(itemRecords(Number(created.id),input,catalog));
  if(itemError){await db.from("bo_occurrences").delete().eq("id",created.id);throw itemError;}
  // O trigger bo_sync_turn_c_confront_state já marca a origem do Turno C
  // como "completed" assim que o confronto do Turno A é inserido.
  // Aqui apenas confirmamos o estado, evitando disputar a mesma atualização
  // com o trigger e gerar falso erro 406 no PostgREST.
  const {data:sourceState,error:ue}=await db.from("bo_occurrences")
    .select("id,confront_state")
    .eq("id",sourceId).eq("record_kind","turn_c_origin")
    .maybeSingle();
  if(ue||!sourceState||sourceState.confront_state!=="completed"){
    await db.from("bo_occurrences").delete().eq("id",created.id);
    if(ue)throw ue;
    throw new Error("Não foi possível confirmar o confronto do Turno A. Atualize a fila e tente novamente.");
  }
  return created;
}

async function updateOccurrence(conferencer:any,body:any){
  const id=Number(body?.id);
  if(!Number.isInteger(id)||id<=0)throw new Error("B.O. inválido.");

  const expectedRevision=Number(body?.expected_revision);
  const expectedStatus=cleanText(body?.expected_status,20);
  if(!Number.isInteger(expectedRevision)||expectedRevision<1||!["pending","returned"].includes(expectedStatus)){
    throw Object.assign(new Error("A edição está desatualizada. Atualize o histórico antes de salvar."),{status:409,code:"40001"});
  }

  const {data:old,error:oldError}=await db.from("bo_occurrences")
    .select("*,items:bo_occurrence_items(*)").eq("id",id)
    .in("status",["pending","returned"]).maybeSingle();
  if(oldError)throw oldError;
  if(!old)throw Object.assign(new Error("Este B.O. não pode mais ser editado. Atualize o histórico."),{status:409,code:"55000"});

  const isOwner=String(old.conferencer_id)===String(conferencer.id);
  if(!isOwner){
    if(old.record_kind!=="turn_a_confront"||!old.source_occurrence_id)throw new Error("Este B.O. não pertence ao seu acesso.");
    const {data:source,error:sourceError}=await db.from("bo_occurrences").select("id")
      .eq("id",old.source_occurrence_id).eq("conferencer_id",conferencer.id)
      .eq("record_kind","turn_c_origin").maybeSingle();
    if(sourceError)throw sourceError;
    if(!source)throw new Error("Este B.O. não pertence ao seu acesso.");
  }
  if(Number(old.revision)!==expectedRevision||old.status!==expectedStatus){
    throw Object.assign(new Error("Este B.O. foi alterado desde que você abriu a edição. Atualize o histórico e tente novamente."),{status:409,code:"40001"});
  }
  if(old.record_kind==="turn_c_origin"&&old.confront_state==="completed"){
    throw Object.assign(new Error("O B.O. do Turno C já foi confrontado e não pode mais ser alterado."),{status:409,code:"55000"});
  }

  const input=validateOccurrenceInput(body?.occurrence);
  if(old.record_kind==="turn_a_confront"&&input.shift!=="A")throw new Error("O confronto oficial deve permanecer no Turno A.");
  const catalog=await catalogForCodes(input.items.map((x:any)=>x.sku_code));
  const header={
    occurrence_date:input.occurrence_date,
    occurrence_time:input.occurrence_time,
    shift:old.record_kind==="turn_a_confront"?"A":input.shift,
    movement_type:input.movement_type,
    location:input.location,
    subject_type:input.subject_type,
    factory_name:input.factory_name,
    employee_name:input.employee_name,
    employee_function:input.employee_function,
    reason:input.reason,
    responsibility:input.responsibility,
    comments:input.comments,
    interview_report:input.interview_report
  };

  const {data:updated,error:updateError}=await db.rpc("bo_update_occurrence_atomic",{
    p_id:id,
    p_editor_id:conferencer.id,
    p_expected_revision:expectedRevision,
    p_expected_status:expectedStatus,
    p_header:header,
    p_items:itemRecords(id,input,catalog)
  });
  if(updateError){
    const code=String(updateError.code||"");
    const status=["40001","55000","P0002","P0001"].includes(code)?409:
      code==="42501"?403:
      (code.startsWith("22")||code.startsWith("23"))?400:500;
    throw Object.assign(new Error(String(updateError.message||"Falha ao salvar a edição do B.O.")),{status,code});
  }
  if(!updated||typeof updated!=="object"||!updated.id){
    throw Object.assign(new Error("A edição não retornou confirmação válida do banco."),{status:500});
  }
  return updated;
}

async function cancelOccurrence(conferencer:any,body:any){
  const id=Number(body?.id);if(!Number.isInteger(id)||id<=0)throw new Error("B.O. inválido.");
  const {data:old,error:oe}=await db.from("bo_occurrences").select("id,record_kind,source_occurrence_id,confront_state").eq("id",id).eq("conferencer_id",conferencer.id).maybeSingle();
  if(oe)throw oe;if(!old)throw new Error("B.O. não encontrado.");
  if(old.record_kind==="turn_c_origin"&&old.confront_state==="completed")throw new Error("O registro do Turno C já foi confrontado e deve permanecer no histórico.");
  const now=new Date().toISOString();
  const {data,error}=await db.from("bo_occurrences").update({status:"cancelled",cancelled_at:now,updated_at:now})
    .eq("id",id).eq("conferencer_id",conferencer.id).in("status",["pending","returned"])
    .select("id,bo_number,status,cancelled_at,record_kind,source_occurrence_id").maybeSingle();
  if(error)throw error;if(!data)throw new Error("Este B.O. não pode mais ser excluído.");
  if(old.record_kind==="turn_a_confront"&&old.source_occurrence_id){
    await db.from("bo_occurrences").update({confront_state:"awaiting",updated_at:now}).eq("id",old.source_occurrence_id).eq("record_kind","turn_c_origin");
  }
  return data;
}

function historyCutoffDate(){
  const d=new Date();
  d.setUTCDate(d.getUTCDate()-30);
  return d.toISOString().slice(0,10);
}
function maxDate(a:string,b:string){return a&&a>b?a:b;}

async function dashboard(body:any){
  const cutoff=historyCutoffDate();
  const requestedFrom=/^\d{4}-\d{2}-\d{2}$/.test(String(body?.from||""))?String(body.from):"";
  const requestedTo=/^\d{4}-\d{2}-\d{2}$/.test(String(body?.to||""))?String(body.to):"";
  const from=requestedFrom?maxDate(requestedFrom,cutoff):cutoff;
  const to=requestedTo||"";

  // Controle trabalha com uma ocorrência lógica por linha:
  // standard = a própria linha; Turno C = origem C. O confronto A é detalhe da origem.
  let query=db.from("bo_occurrences")
    .select(occurrenceSelect)
    .neq("record_kind","turn_a_confront")
    .gte("occurrence_date",from)
    .order("occurrence_date",{ascending:false})
    .order("id",{ascending:false})
    .limit(500);
  const status=String(body?.status||"all");
  if(["pending","validated","returned","cancelled"].includes(status))query=query.eq("status",status);
  if(to)query=query.lte("occurrence_date",to);
  const {data,error}=await query;if(error)throw error;

  let countQuery=db.from("bo_occurrences")
    .select("status,record_kind")
    .neq("record_kind","turn_a_confront")
    .gte("occurrence_date",from)
    .limit(5000);
  if(to)countQuery=countQuery.lte("occurrence_date",to);
  const {data:countRows,error:countError}=await countQuery;if(countError)throw countError;

  const logicalRows=await hydrateOfficials(data||[]);
  const search=normalizeMatch(body?.search||"");
  const rows=search?logicalRows.filter((row:any)=>{
    const official=row.official||null;
    const fields=[
      row.bo_number,row.subject_type,row.factory_name,row.employee_name,row.employee_function,row.reason,row.location,row.conferencer?.display_name,
      ...(row.items||[]).flatMap((x:any)=>[x.sku_code,x.sku_name]),
      official?.bo_number,official?.subject_type,official?.factory_name,official?.employee_name,official?.employee_function,official?.reason,official?.location,official?.conferencer?.display_name,
      ...(official?.items||[]).flatMap((x:any)=>[x.sku_code,x.sku_name]),
    ];
    return normalizeMatch(fields.join(" ")).includes(search);
  }):logicalRows;

  const counts={pending:0,validated:0,returned:0};
  for(const row of countRows||[]){if(row.status in counts)(counts as any)[row.status]++;}
  return{occurrences:rows,counts,history_cutoff:cutoff};
}
async function reviewOccurrence(user:any,body:any){
  const id=Number(body?.id),decision=String(body?.decision||"");
  if(!Number.isInteger(id)||id<=0||!["validated","returned"].includes(decision))throw new Error("Decisão inválida.");
  const {data:row,error:re}=await db.from("bo_occurrences").select("id,record_kind,confront_state,status").eq("id",id).maybeSingle();
  if(re)throw re;if(!row)throw new Error("B.O. não encontrado.");
  let targetId=Number(row.id);
  if(row.record_kind==="turn_c_origin"){
    if(row.confront_state!=="completed")throw new Error("Este B.O. do Turno C ainda aguarda confronto do Turno A.");
    const {data:official,error:oe}=await db.from("bo_occurrences")
      .select("id,status")
      .eq("source_occurrence_id",row.id)
      .eq("record_kind","turn_a_confront")
      .neq("status","cancelled")
      .order("id",{ascending:false})
      .limit(1)
      .maybeSingle();
    if(oe)throw oe;if(!official)throw new Error("Confronto oficial do Turno A não encontrado.");
    targetId=Number(official.id);
  }
  const comment=cleanText(body?.comment,2000);
  if(decision==="returned"&&!comment)throw new Error("Informe o motivo da devolução.");
  const values={status:decision,validation_comment:comment||null,validated_by:user.id,validated_at:new Date().toISOString(),updated_at:new Date().toISOString()};
  const {data,error}=await db.from("bo_occurrences").update(values).eq("id",targetId).eq("status","pending").select("id,bo_number,status,source_occurrence_id").maybeSingle();
  if(error)throw error;if(!data)throw new Error("O B.O. já foi tratado ou não existe.");return data;
}

async function bulkValidateOccurrences(user:any,body:any){
  const ids=[...new Set((Array.isArray(body?.ids)?body.ids:[]).map((x:any)=>Number(x)).filter((id:number)=>Number.isInteger(id)&&id>0))].slice(0,500);
  if(!ids.length)throw new Error("Selecione ao menos um B.O. para validar.");

  const {data:selectedRows,error:selectedError}=await db.from("bo_occurrences")
    .select("id,record_kind,confront_state,status")
    .in("id",ids);
  if(selectedError)throw selectedError;

  const targetBySelected=new Map<number,number>();
  const confrontedOrigins=(selectedRows||[]).filter((row:any)=>row.status==="pending"&&row.record_kind==="turn_c_origin"&&row.confront_state==="completed").map((row:any)=>Number(row.id));
  for(const row of selectedRows||[]){
    if(row.status!=="pending")continue;
    if(row.record_kind!=="turn_c_origin")targetBySelected.set(Number(row.id),Number(row.id));
  }

  if(confrontedOrigins.length){
    const {data:officials,error:officialError}=await db.from("bo_occurrences")
      .select("id,source_occurrence_id,status")
      .in("source_occurrence_id",confrontedOrigins)
      .eq("record_kind","turn_a_confront")
      .neq("status","cancelled")
      .order("id",{ascending:false});
    if(officialError)throw officialError;
    const latestBySource=new Map<number,any>();
    for(const official of officials||[]){
      const sourceId=Number(official.source_occurrence_id);
      if(!latestBySource.has(sourceId))latestBySource.set(sourceId,official);
    }
    for(const sourceId of confrontedOrigins){
      const official=latestBySource.get(sourceId);
      if(official&&official.status==="pending")targetBySelected.set(sourceId,Number(official.id));
    }
  }

  const targetIds=[...new Set(targetBySelected.values())];
  if(!targetIds.length)return{validated:[],validated_count:0,skipped_count:ids.length};

  const now=new Date().toISOString();
  const values={status:"validated",validation_comment:null,validated_by:user.id,validated_at:now,updated_at:now};
  const {data,error}=await db.from("bo_occurrences")
    .update(values)
    .in("id",targetIds)
    .eq("status","pending")
    .select("id,bo_number,status,source_occurrence_id");
  if(error)throw error;

  const validated=data||[];
  const successfulTargets=new Set(validated.map((row:any)=>Number(row.id)));
  const validatedLogical=[...targetBySelected.entries()].filter(([,targetId])=>successfulTargets.has(Number(targetId))).length;
  return{validated,validated_count:validatedLogical,skipped_count:Math.max(0,ids.length-validatedLogical)};
}

async function validatedForExport(body:any){
  const cutoff=historyCutoffDate();
  const all:any[]=[];
  for(let from=0;;from+=500){
    let query=db.from("bo_occurrences").select(occurrenceSelect).eq("status","validated").neq("record_kind","turn_c_origin").gte("occurrence_date",cutoff).order("occurrence_date",{ascending:true}).order("id",{ascending:true}).range(from,from+499);
    const {data,error}=await query;if(error)throw error;all.push(...(data||[]));if((data||[]).length<500)break;
  }
  // Use the validated confrontation quantities once, attributed to the originating shift.
  const exportRows=await hydrateSources(all);
  const requestedFrom=/^\d{4}-\d{2}-\d{2}$/.test(String(body?.from||""))?String(body.from):"";
  const from=requestedFrom?maxDate(requestedFrom,cutoff):cutoff;
  const to=/^\d{4}-\d{2}-\d{2}$/.test(String(body?.to||""))?String(body.to):"";
  const filteredRows=exportRows.filter((row:any)=>{
    const logicalDate=row.record_kind==="turn_a_confront"&&row.source?.occurrence_date?row.source.occurrence_date:row.occurrence_date;
    return (!from||logicalDate>=from)&&(!to||logicalDate<=to);
  });
  const pa:any[]=[],daily:any[]=[];
  for(const row of filteredRows)for(const item of row.items||[]){
    const qty=Number(item.discarded_qty??0),factor=item.factor_hecto==null||item.factor_hecto_commercial==null?null:Number(item.factor_hecto)*Number(item.factor_hecto_commercial),cost=item.average_cost==null?null:Number(item.average_cost);
    const validator=row.validator?.display_name||row.validator?.username||"";
    const subjectType=row.subject_type||"Funcionário";
    const subjectName=subjectType==="Funcionário"?row.employee_name:(subjectType==="Fábrica"?(row.factory_name||"Fábrica"):"Armazém");
    const subjectFunction=subjectType==="Funcionário"?row.employee_function:"";
    const exportShift=row.record_kind==="turn_a_confront"&&row.source?.record_kind==="turn_c_origin"?row.source.shift:row.shift;
    const exportDate=row.record_kind==="turn_a_confront"&&row.source?.occurrence_date?row.source.occurrence_date:row.occurrence_date;
    pa.push({
      "Data":exportDate,
      "Responsável":subjectName,
      "Código":item.sku_code,
      "Descrição do produto":item.sku_name,
      "Qtde":qty,
      "Motivo":row.reason,
      "Situação":situationFromReason(row.reason),
      "Área/ Local":row.location,
      "Conferente":row.conferencer?.display_name||"",
      "Turno":exportShift,
    });
    daily.push({
      "Código":item.sku_code,"Produto":item.sku_name,"Situação":situationFromReason(row.reason),"Quantidade":qty,
      "Responsável":subjectName,"Função":subjectFunction,"Área":row.location,"Turno":exportShift,
      "B.O.":row.bo_number,"Data":exportDate,"Motivo":row.reason,
    });
  }
  return{pa,daily,occurrence_count:filteredRows.length,item_count:pa.length};
}

async function issuePins(rows:any[]){
  const issued=await Promise.all(rows.map(async row=>{
    const pin=randomPin(),record=await pinRecord(pin);
    if(!(await verifyPinRecord(pin,record)).valid)throw new Error("Falha ao preparar PIN. Nenhum código foi entregue.");
    return{row,pin,record};
  }));
  for(const entry of issued){
    const {data:saved,error}=await db.from("bo_conferencers").update({...entry.record,pin_admin_value:null}).eq("id",entry.row.id).select("id,pin_salt,pin_hash").single();
    if(error)throw error;
    if(!saved||!(await verifyPinRecord(entry.pin,saved)).valid)throw new Error("Não foi possível confirmar o PIN salvo. Recarregue o cadastro antes de entregar o código.");
    const {error:sessionError}=await db.from("bo_conferencer_sessions").delete().eq("conferencer_id",entry.row.id);if(sessionError)throw sessionError;
  }
  return issued.map(x=>({id:x.row.id,display_name:x.row.display_name,pin:x.pin}));
}

Deno.serve(async(req:Request)=>{
  if(req.method==="OPTIONS")return new Response("ok",{headers:responseHeaders(req)});
  if(req.method!=="POST")return json(req,{error:"Método não permitido."},405);
  try{
    const body=await readBody(req),action=String(body?.action||"");

    if(action==="conferencers"){
      const {data,error}=await db.from("bo_conferencers").select("id,display_name,pin_hash").eq("active",true).order("display_name");if(error)throw error;
      return json(req,{conferencers:(data||[]).map((x:any)=>({id:x.id,display_name:x.display_name,pin_ready:!!x.pin_hash}))});
    }
    if(action==="pin_login"){
      const id=cleanText(body?.conferencer_id,60),pin=cleanText(body?.pin,12);
      const {data:row,error:readError}=await db.from("bo_conferencers").select("id,display_name,pin_salt,pin_hash,failed_attempts,locked_until,active,master_app_user_id").eq("id",id).eq("active",true).maybeSingle();
      if(readError){console.error("PIN credential read failed",{code:readError.code});return json(req,{error:"Não foi possível validar o acesso agora. Tente novamente."},503);}
      const locked=!!row?.locked_until&&Date.parse(row.locked_until)>Date.now();
      let verification={valid:false,legacy:false};
      let masterActive=true;
      if(row?.master_app_user_id){const {data:admin,error}=await db.from("app_users").select("id").eq("id",row.master_app_user_id).eq("active",true).eq("role","admin").maybeSingle();if(error)throw error;masterActive=!!admin;}
      if(row&&!locked&&masterActive&&validPinInput(pin,row)){
        try{verification=await verifyPinRecord(pin,row);}catch(error){console.error("PIN cryptographic validation failed",{name:error instanceof Error?error.name:"unknown"});return json(req,{error:"Não foi possível validar o acesso agora. Tente novamente."},503);}
      }
      if(!row||!verification.valid){
        if(row&&!locked){const attempts=Number(row.failed_attempts||0)+1;const {error}=await db.from("bo_conferencers").update({failed_attempts:attempts,locked_until:attempts>=MAX_PIN_ATTEMPTS?new Date(Date.now()+LOCK_MINUTES*60000).toISOString():null,updated_at:new Date().toISOString()}).eq("id",row.id);if(error)throw error;}
        return json(req,{error:locked?"Acesso temporariamente bloqueado. Aguarde 15 minutos.":"Conferente ou PIN inválido."},locked?429:401);
      }
      const update=verification.legacy?await pinRecord(pin,{master:!!row.master_app_user_id}):{failed_attempts:0,locked_until:null,updated_at:new Date().toISOString()};
      // Compare the credential read above so a concurrent administrative reset wins.
      const {data:confirmed,error:confirmError}=await db.from("bo_conferencers").update(update).eq("id",row.id).eq("pin_hash",row.pin_hash).eq("pin_salt",row.pin_salt).eq("active",true).select("id").maybeSingle();
      if(confirmError)throw confirmError;
      if(!confirmed)return json(req,{error:"O cadastro foi atualizado durante o acesso. Tente novamente."},409);
      if(verification.legacy)console.info("PIN salt encoding upgraded",{conferencer_id:row.id});
      await db.from("bo_conferencer_sessions").delete().eq("conferencer_id",row.id).lt("expires_at",new Date().toISOString());
      const token=randomToken(),expiresAt=new Date(Date.now()+PIN_SESSION_HOURS*3600000).toISOString();
      const {error}=await db.from("bo_conferencer_sessions").insert({conferencer_id:row.id,token_hash:await sha256(token),expires_at:expiresAt});if(error)throw error;
      return json(req,{token,expires_at:expiresAt,conferencer:{id:row.id,display_name:row.display_name}});
    }

    if(["bo_session","picking_product","catalog_search","employee_search","submit","my_occurrences","confront_queue","confront_submit","confront_group_submit","resubmit","update_occurrence","delete_occurrence","bo_logout"].includes(action)){
      const conferencer=await requireBoSession(req);if(!conferencer)return json(req,{error:"PIN expirado. Identifique-se novamente."},401);
      if(action==="picking_product"){
        const code=String(body.code||"").replace(/^0+(?=\d)/,"");
        if(!/^\d{1,12}$/.test(code))return json(req,{error:"Informe um código válido."},400);
        const {data,error}=await db.rpc("picking_plate_product",{p_code:code});if(error)throw error;
        return json(req,{product:data?.[0]||null});
      }
      if(action==="bo_session")return json(req,{conferencer:{id:conferencer.id,display_name:conferencer.display_name}});
      if(action==="bo_logout"){await db.from("bo_conferencer_sessions").delete().eq("id",conferencer.session_id);return json(req,{ok:true});}
      if(action==="catalog_search"){
        const search=safeSearch(body?.query);if(!search)return json(req,{items:[]});
        const fields="sku_code,sku_name,factor_hecto,factor_hecto_commercial,average_cost";
        const requests:any[]=[db.from("product_catalog").select(fields).ilike("sku_name",`%${search}%`).limit(15)];
        if(/^\d+$/.test(search))requests.unshift(db.from("product_catalog").select(fields).ilike("sku_code",`${search}%`).limit(15));
        const results=await Promise.all(requests);for(const result of results)if(result.error)throw result.error;
        const seen=new Set(),items:any[]=[];for(const result of results)for(const item of result.data||[]){if(!seen.has(item.sku_code)){seen.add(item.sku_code);items.push(item);if(items.length===20)break;}}
        return json(req,{items});
      }
      if(action==="employee_search"){
        const search=safeSearch(body?.query);if(search.length<2)return json(req,{employees:[]});
        const {data,error}=await db.from("bo_employee_directory").select("employee_name,job_title,shift").eq("active",true).ilike("employee_name",`%${search}%`).order("employee_name").limit(15);if(error)throw error;
        return json(req,{employees:data||[]});
      }
      if(action==="submit")return json(req,{occurrence:await createOccurrence(conferencer,body)},201);
      if(action==="my_occurrences"){const result={occurrences:await myOccurrences(conferencer)};scheduleShadowRead("bo",action,{kind:"conferencer",conferencer_id:conferencer.id},body,result);return json(req,result);}
      if(action==="confront_queue"){const result={occurrences:await confrontQueue()};scheduleShadowRead("bo",action,{kind:"conferencer",conferencer_id:conferencer.id},body,result);return json(req,result);}
      if(action==="confront_group_submit")return json(req,{result:await submitGrouped(db,conferencer,body)},201);
      if(["confront_submit","update_occurrence","resubmit","delete_occurrence"].includes(action)){
        const reserved=await db.from("bo_confront_list_sources").select("source_id,list:bo_confront_lists(status)").eq("source_id",Number(body.source_id||body.id)).maybeSingle();
        if(reserved.error)throw reserved.error;
        if(reserved.data?.list?.status==="pending")throw new Error("Este B.O. está em confronto agrupado, aguardando o Controle.");
      }
      if(action==="confront_submit")return json(req,{occurrence:await createConfrontation(conferencer,body)},201);
      if(action==="resubmit"||action==="update_occurrence")return json(req,{occurrence:await updateOccurrence(conferencer,body)});
      if(action==="delete_occurrence")return json(req,{occurrence:await cancelOccurrence(conferencer,body)});
    }

    const user=await requireAppUser(req);if(!user)return json(req,{error:"Sessão do painel inválida ou expirada."},401);
    if(action==="confront_group_pending"||action==="confront_group_resolve"){
      if(!isValidator(user))return json(req,{error:"Acesso restrito ao Controle."},403);
      if(action==="confront_group_resolve")return json(req,{result:await resolveGrouped(db,user,body)});
      const pending=await db.from("bo_confront_lists").select("*").eq("status","pending").order("created_at");
      if(pending.error)throw pending.error;const result={lists:pending.data||[]};scheduleShadowRead("bo",action,{kind:"app_user",legacy_app_user_id:user.id},body,result);return json(req,result);
    }
    if(action==="permissions")return json(req,{can_validate:isValidator(user),can_manage_pins:user.role==="admin",can_delete:user.role==="admin",user:{display_name:user.display_name,role:user.role}});
    if(action==="admin_delete_occurrence"){
      if(user.role!=="admin")return json(req,{error:"Somente administradores podem excluir B.O.s."},403);
      const id=Number(body?.id);if(!Number.isInteger(id)||id<=0)throw new Error("B.O. inválido.");
      const {data:selected,error:selectError}=await db.from("bo_occurrences").select("id,bo_number,record_kind,source_occurrence_id,status").eq("id",id).maybeSingle();
      if(selectError)throw selectError;if(!selected)throw new Error("B.O. não encontrado.");
      const logicalId=selected.record_kind==="turn_a_confront"&&selected.source_occurrence_id?Number(selected.source_occurrence_id):Number(selected.id);
      const {data:logical,error:logicalError}=await db.from("bo_occurrences").select("id,bo_number,record_kind,status").eq("id",logicalId).maybeSingle();
      if(logicalError)throw logicalError;if(!logical)throw new Error("B.O. de origem não encontrado.");
      const now=new Date().toISOString();
      if(logical.record_kind==="turn_c_origin"){
        const {error:childError}=await db.from("bo_occurrences").update({status:"cancelled",cancelled_at:now,updated_at:now})
          .eq("source_occurrence_id",logicalId).eq("record_kind","turn_a_confront").neq("status","cancelled");
        if(childError)throw childError;
      }
      const {data:cancelled,error:cancelError}=await db.from("bo_occurrences").update({status:"cancelled",cancelled_at:now,updated_at:now})
        .eq("id",logicalId).neq("status","cancelled").select("id,bo_number,status").maybeSingle();
      if(cancelError)throw cancelError;
      const {error:auditError}=await db.from("admin_delete_audit").insert({module:"BO",entity_type:"bo_occurrence",entity_id:String(logicalId),reference:logical.bo_number,deleted_by:user.id});
      if(auditError)throw auditError;
      return json(req,{ok:true,reference:logical.bo_number,occurrence:cancelled||logical});
    }
    if(!isValidator(user))return json(req,{error:"Sem autorização para acessar o Controle de B.O."},403);
    if(action==="dashboard"){const result=await dashboard(body);scheduleShadowRead("bo",action,{kind:"app_user",legacy_app_user_id:user.id},body,result);return json(req,result);}
    if(action==="review")return json(req,{occurrence:await reviewOccurrence(user,body)});
    if(action==="bulk_validate")return json(req,await bulkValidateOccurrences(user,body));
    if(action==="export"){const result=await validatedForExport(body);scheduleShadowRead("bo",action,{kind:"app_user",legacy_app_user_id:user.id},body,result);return json(req,result);}
    if(action==="pin_status"){
      if(user.role!=="admin")return json(req,{error:"Somente administradores gerenciam PINs."},403);
      const {data,error}=await db.from("bo_conferencers").select("id,display_name,pin_hash,pin_updated_at,active").order("display_name");if(error)throw error;
      return json(req,{conferencers:(data||[]).map((x:any)=>({id:x.id,display_name:x.display_name,pin_ready:!!x.pin_hash,pin:null,pin_updated_at:x.pin_updated_at,active:x.active}))});
    }
    if(action==="generate_missing_pins"){
      if(user.role!=="admin")return json(req,{error:"Somente administradores gerenciam PINs."},403);
      const {data,error}=await db.from("bo_conferencers").select("id,display_name").eq("active",true).is("pin_hash",null).order("display_name");if(error)throw error;
      return json(req,{issued:await issuePins(data||[])});
    }
    if(action==="reset_pin"){
      if(user.role!=="admin")return json(req,{error:"Somente administradores gerenciam PINs."},403);
      const id=cleanText(body?.id,60);const {data,error}=await db.from("bo_conferencers").select("id,display_name").eq("id",id).eq("active",true).maybeSingle();if(error)throw error;if(!data)throw new Error("Conferente não encontrado.");
      return json(req,{issued:(await issuePins([data]))[0]});
    }
    return json(req,{error:"Ação inválida."},400);
  }catch(error){
    console.error(error);
    const message=error instanceof Error?error.message:(typeof (error as any)?.message==="string"?(error as any).message:"Erro interno no B.O. Digital.");
    const code=typeof (error as any)?.code==="string"?(error as any).code:null;
    return json(req,{error:message,code},Number((error as any)?.status)||500);
  }
});

