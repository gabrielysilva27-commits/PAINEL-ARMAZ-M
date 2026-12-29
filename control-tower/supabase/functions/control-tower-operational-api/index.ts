import { createClient } from "jsr:@supabase/supabase-js@2.57.4";
import { submitGrouped, resolveGrouped } from "./group-confront.mjs";
import { cleanText, normalizeCode, normalizeMatch, validateOccurrenceInput } from "./bo-core.mjs";

const URL=Deno.env.get("SUPABASE_URL")!;
const ANON_KEY=Deno.env.get("SUPABASE_ANON_KEY")!;
const SERVICE_KEY=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const LEGACY_BO_API="https://wzawtpadchtnvtclyghm.supabase.co/functions/v1/bo-api";
const db=createClient(URL,SERVICE_KEY,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
const ALLOWED_ORIGINS=new Set([
 "https://control-tower.gabrielysilva27.workers.dev",
 "https://painel-armaz-m.workers.dev",
 "https://painel-armaz-m.gabrielysilva27.workers.dev"
]);
function corsHeaders(req:Request){
 const origin=req.headers.get("origin")||"";
 const allowed=ALLOWED_ORIGINS.has(origin)||origin.startsWith("http://localhost:")||origin.startsWith("http://127.0.0.1:")
  ? origin:"https://control-tower.gabrielysilva27.workers.dev";
 return {"Access-Control-Allow-Origin":allowed,"Access-Control-Allow-Headers":"authorization, apikey, content-type, x-bo-token","Access-Control-Allow-Methods":"POST, OPTIONS","Access-Control-Max-Age":"600","Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store","Vary":"Origin","X-Content-Type-Options":"nosniff"};
}
const json=(req:Request,body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:corsHeaders(req)});
const fail=(message:string,status=400)=>Object.assign(new Error(message),{status});
function b64url(bytes:Uint8Array){let s="";for(const b of bytes)s+=String.fromCharCode(b);return btoa(s).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/g,"");}
function randomToken(size=32){return b64url(crypto.getRandomValues(new Uint8Array(size)));}
async function sha256(text:string){return b64url(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(text))));}
async function readBody(req:Request){
 const raw=await req.text();if(raw.length>5_000_000)throw fail("Solicitação excede o limite permitido.",413);
 let body:any;try{body=JSON.parse(raw||"{}");}catch{throw fail("JSON inválido.");}
 if(!body||typeof body!=="object"||Array.isArray(body))throw fail("Solicitação inválida.");
 return body;
}
function bearerToken(req:Request){const match=(req.headers.get("authorization")||"").match(/^Bearer\s+(.+)$/i);return match?.[1]?.trim()||"";}

async function getControlTowerIdentity(req:Request,module:"bo"|"conciliacao"){
 const token=bearerToken(req);if(!token||token.length<40||token.length>8192)return null;
 const authClient=createClient(URL,ANON_KEY,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},global:{headers:{Authorization:"Bearer "+token}}});
 const {data:authData,error:authError}=await authClient.auth.getUser(token);
 if(authError||!authData?.user)return null;
 const [pr,ar]=await Promise.all([
  db.from("profiles").select("id,role,full_name,must_change_password").eq("id",authData.user.id).maybeSingle(),
  db.from("ct_ops_user_module_access").select("*").eq("user_id",authData.user.id).eq("active",true).maybeSingle()
 ]);
 if(pr.error)throw pr.error;if(ar.error)throw ar.error;
 const profile=pr.data,access=ar.data;
 if(!profile||!access||profile.must_change_password||!["admin","operator","viewer"].includes(String(profile.role)))return null;
 if(!Array.isArray(access.allowed_modules)||!access.allowed_modules.includes(module))return null;
 return {id:profile.id,role:profile.role,display_name:profile.full_name||access.full_name_snapshot||"",username:profile.full_name||access.full_name_snapshot||"",can_validate_bo:access.can_validate_bo===true,can_cancel_bo:access.can_cancel_bo===true,can_manage_conciliation:access.can_manage_conciliation===true,source_app_user_id:access.legacy_app_user_id||null,access};
}
async function requireBoSession(req:Request){
 const token=req.headers.get("x-bo-token")||"";if(!token||token.length>8192)return null;
 let response:Response;
 try{
  response=await fetch(LEGACY_BO_API,{method:"POST",headers:{"Content-Type":"application/json","x-bo-token":token},body:JSON.stringify({action:"bo_session"}),signal:AbortSignal.timeout(8000)});
 }catch{throw fail("Não foi possível confirmar a sessão PIN do Portal dos Conferentes.",502);}
 const payload=await response.json().catch(()=>({}));
 if(!response.ok||!payload?.conferencer?.id)return null;
 const {data,error}=await db.from("ct_ops_bo_conferencers").select("id,display_name,active").eq("id",payload.conferencer.id).eq("active",true).maybeSingle();
 if(error)throw error;if(!data)return null;
 return {...data,is_conferencer:true,can_manage:false};
}
function cleanSearch(value:unknown,max=80){return cleanText(value,max).replace(/[%_*,()]/g," ").replace(/\s+/g," ").trim();}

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
  const {data,error}=await db.from("ct_ops_product_catalog").select("sku_code,sku_name,factor_hecto,factor_hecto_commercial,average_cost").in("sku_code",unique);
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
  const {data:created,error}=await db.from("ct_ops_bo_occurrences").insert(header).select("id,bo_number,status,submitted_at").single();
  if(error)throw error;
  const {error:itemError}=await db.from("ct_ops_bo_occurrence_items").insert(itemRecords(Number(created.id),input,catalog));
  if(itemError){await db.from("ct_ops_bo_occurrences").delete().eq("id",created.id);throw itemError;}
  return created;
}

const occurrenceSelect="id,bo_number,occurrence_date,occurrence_time,shift,movement_type,location,subject_type,factory_name,employee_name,employee_function,reason,responsibility,comments,interview_report,status,revision,validation_comment,validated_at,cancelled_at,submitted_at,updated_at,record_kind,source_occurrence_id,confront_state,conferencer:ct_ops_bo_conferencers(display_name),validated_by_name,items:ct_ops_bo_occurrence_items(id,line_no,sku_code,sku_name,total_qty,repacked_qty,discarded_qty,factor_hecto,factor_hecto_commercial,average_cost,invoice_number,lot_number,expiry_date)";


function withValidator(row:any){
  if(!row||typeof row!=="object")return row;
  const name=String(row.validated_by_name||"").trim();
  const copy={...row};delete copy.validated_by_name;
  copy.validator=name?{display_name:name,username:name}:null;
  return copy;
}

async function hydrateSources(rows:any[]){
  const ids=[...new Set((rows||[]).map((r:any)=>Number(r.source_occurrence_id)).filter((id:number)=>Number.isInteger(id)&&id>0))];
  if(!ids.length)return (rows||[]).map(withValidator);
  const {data,error}=await db.from("ct_ops_bo_occurrences").select("id,bo_number,shift,record_kind,confront_state,status,occurrence_date").in("id",ids);
  if(error)throw error;
  const byId=new Map((data||[]).map((r:any)=>[Number(r.id),r]));
  return (rows||[]).map((r:any)=>withValidator({...r,source:r.source_occurrence_id?byId.get(Number(r.source_occurrence_id))||null:null}));
}

async function hydrateOfficials(rows:any[]){
  const sourceIds=[...new Set((rows||[]).filter((r:any)=>r.record_kind==="turn_c_origin").map((r:any)=>Number(r.id)).filter((id:number)=>Number.isInteger(id)&&id>0))];
  if(!sourceIds.length)return (rows||[]).map(withValidator);
  const {data,error}=await db.from("ct_ops_bo_occurrences")
    .select(occurrenceSelect)
    .in("source_occurrence_id",sourceIds)
    .eq("record_kind","turn_a_confront")
    .order("id",{ascending:false});
  if(error)throw error;
  const bySource=new Map<number,any>();
  for(const rawOfficial of data||[]){
    const official=withValidator(rawOfficial);
    const sourceId=Number(official.source_occurrence_id),current=bySource.get(sourceId);
    if(!current||(current.status==="cancelled"&&official.status!=="cancelled"))bySource.set(sourceId,official);
  }
  return (rows||[]).map((r:any)=>withValidator({...r,official:r.record_kind==="turn_c_origin"?bySource.get(Number(r.id))||null:null}));
}

async function myOccurrences(conferencer:any){
  const {data,error}=await db.from("ct_ops_bo_occurrences").select(occurrenceSelect).eq("conferencer_id",conferencer.id).order("submitted_at",{ascending:false}).limit(100);
  if(error)throw error;
  const reserved=await db.from("ct_ops_bo_confront_list_sources").select("source_id");if(reserved.error)throw reserved.error;
  const excluded=new Set((reserved.data||[]).map((x:any)=>Number(x.source_id)));
  const ownRows=(data||[]).filter((x:any)=>!excluded.has(Number(x.id)));
  // Quando o B.O. do Turno C é confrontado pelo Turno A, a ocorrência oficial
  // fica vinculada ao PIN do conferente do Turno A. Se ela for devolvida,
  // também precisa aparecer para o responsável pelo B.O. de origem.
  const sourceIds=ownRows.filter((x:any)=>x.record_kind==="turn_c_origin").map((x:any)=>Number(x.id));
  let returnedOfficials:any[]=[];
  if(sourceIds.length){
    const {data:officials,error:officialError}=await db.from("ct_ops_bo_occurrences")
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
  const {data,error}=await db.from("ct_ops_bo_occurrences")
    .select(occurrenceSelect)
    .eq("record_kind","turn_c_origin")
    .eq("confront_state","awaiting")
    .neq("status","cancelled")
    .order("occurrence_date",{ascending:true})
    .order("id",{ascending:true})
    .limit(200);
  if(error)throw error;
  const reserved=await db.from("ct_ops_bo_confront_list_sources").select("source_id");if(reserved.error)throw reserved.error;
  const excluded=new Set((reserved.data||[]).map((x:any)=>Number(x.source_id)));
  return await hydrateSources((data||[]).filter((x:any)=>!excluded.has(Number(x.id))));
}

async function createConfrontation(conferencer:any,body:any){
  const sourceId=Number(body?.source_id);if(!Number.isInteger(sourceId)||sourceId<=0)throw new Error("B.O. de origem inválido.");
  const {data:source,error:se}=await db.from("ct_ops_bo_occurrences")
    .select("*,items:ct_ops_bo_occurrence_items(*)")
    .eq("id",sourceId).eq("record_kind","turn_c_origin").neq("status","cancelled").maybeSingle();
  if(se)throw se;if(!source)throw new Error("B.O. do Turno C não encontrado.");
  if(source.confront_state==="completed")throw new Error("Este B.O. do Turno C já possui confronto do Turno A.");

  const input=validateOccurrenceInput(body?.occurrence);
  if(input.shift!=="A")throw new Error("O confronto oficial deve ser registrado pelo Turno A.");
  const catalog=await catalogForCodes(input.items.map((x:any)=>x.sku_code));
  const {data:existing,error:ee}=await db.from("ct_ops_bo_occurrences").select("id,bo_number,status")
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
  const {data:created,error}=await db.from("ct_ops_bo_occurrences").insert(header).select("id,bo_number,status,submitted_at,record_kind,source_occurrence_id").single();
  if(error){
    if(error.code==="23505")throw new Error("Este B.O. do Turno C já foi assumido para confronto.");
    throw error;
  }
  const {error:itemError}=await db.from("ct_ops_bo_occurrence_items").insert(itemRecords(Number(created.id),input,catalog));
  if(itemError){await db.from("ct_ops_bo_occurrences").delete().eq("id",created.id);throw itemError;}
  // O trigger bo_sync_turn_c_confront_state já marca a origem do Turno C
  // como "completed" assim que o confronto do Turno A é inserido.
  // Aqui apenas confirmamos o estado, evitando disputar a mesma atualização
  // com o trigger e gerar falso erro 406 no PostgREST.
  const {data:sourceState,error:ue}=await db.from("ct_ops_bo_occurrences")
    .select("id,confront_state")
    .eq("id",sourceId).eq("record_kind","turn_c_origin")
    .maybeSingle();
  if(ue||!sourceState||sourceState.confront_state!=="completed"){
    await db.from("ct_ops_bo_occurrences").delete().eq("id",created.id);
    if(ue)throw ue;
    throw new Error("Não foi possível confirmar o confronto do Turno A. Atualize a fila e tente novamente.");
  }
  return created;
}

async function updateOccurrence(conferencer:any,body:any){
  const id=Number(body?.id);
  if(!Number.isInteger(id)||id<=0)throw new Error("B.O. inválido.");

  const expectedRevision=Number(body?.expected_revision);
  const expectedStatus=String(body?.expected_status||"");
  if(!Number.isInteger(expectedRevision)||expectedRevision<1||!["pending","returned"].includes(expectedStatus)){
    throw Object.assign(new Error("A edição está desatualizada. Atualize o histórico antes de salvar."),{status:409,code:"40001"});
  }

  const {data:old,error:oldError}=await db.from("ct_ops_bo_occurrences")
    .select("*,items:ct_ops_bo_occurrence_items(*)").eq("id",id)
    .in("status",["pending","returned"]).maybeSingle();
  if(oldError)throw oldError;
  if(!old)throw Object.assign(new Error("Este B.O. não pode mais ser editado. Atualize o histórico."),{status:409,code:"55000"});

  const isOwner=String(old.conferencer_id)===String(conferencer.id);
  if(!isOwner){
    if(old.record_kind!=="turn_a_confront"||!old.source_occurrence_id)throw new Error("Este B.O. não pertence ao seu acesso.");
    const {data:source,error:sourceError}=await db.from("ct_ops_bo_occurrences")
      .select("id").eq("id",old.source_occurrence_id)
      .eq("conferencer_id",conferencer.id).eq("record_kind","turn_c_origin").maybeSingle();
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
  const {data:updated,error:updateError}=await db.rpc("ct_ops_bo_update_occurrence_atomic",{
    p_id:id,
    p_editor_id:conferencer.id,
    p_expected_revision:expectedRevision,
    p_expected_status:expectedStatus,
    p_header:{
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
    },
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
  const {data:old,error:oe}=await db.from("ct_ops_bo_occurrences").select("id,record_kind,source_occurrence_id,confront_state").eq("id",id).eq("conferencer_id",conferencer.id).maybeSingle();
  if(oe)throw oe;if(!old)throw new Error("B.O. não encontrado.");
  if(old.record_kind==="turn_c_origin"&&old.confront_state==="completed")throw new Error("O registro do Turno C já foi confrontado e deve permanecer no histórico.");
  const now=new Date().toISOString();
  const {data,error}=await db.from("ct_ops_bo_occurrences").update({status:"cancelled",cancelled_at:now,updated_at:now})
    .eq("id",id).eq("conferencer_id",conferencer.id).in("status",["pending","returned"])
    .select("id,bo_number,status,cancelled_at,record_kind,source_occurrence_id").maybeSingle();
  if(error)throw error;if(!data)throw new Error("Este B.O. não pode mais ser excluído.");
  if(old.record_kind==="turn_a_confront"&&old.source_occurrence_id){
    await db.from("ct_ops_bo_occurrences").update({confront_state:"awaiting",updated_at:now}).eq("id",old.source_occurrence_id).eq("record_kind","turn_c_origin");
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
  let query=db.from("ct_ops_bo_occurrences")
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

  let countQuery=db.from("ct_ops_bo_occurrences")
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
  const {data:row,error:re}=await db.from("ct_ops_bo_occurrences").select("id,record_kind,confront_state,status").eq("id",id).maybeSingle();
  if(re)throw re;if(!row)throw new Error("B.O. não encontrado.");
  let targetId=Number(row.id);
  if(row.record_kind==="turn_c_origin"){
    if(row.confront_state!=="completed")throw new Error("Este B.O. do Turno C ainda aguarda confronto do Turno A.");
    const {data:official,error:oe}=await db.from("ct_ops_bo_occurrences")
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
  const values={status:decision,validation_comment:comment||null,validated_by:user.id,validated_by_name:user.display_name||null,source_validated_by:user.source_app_user_id||null,validated_at:new Date().toISOString(),updated_at:new Date().toISOString()};
  const {data,error}=await db.from("ct_ops_bo_occurrences").update(values).eq("id",targetId).eq("status","pending").select("id,bo_number,status,source_occurrence_id").maybeSingle();
  if(error)throw error;if(!data)throw new Error("O B.O. já foi tratado ou não existe.");return data;
}

async function bulkValidateOccurrences(user:any,body:any){
  const ids=[...new Set((Array.isArray(body?.ids)?body.ids:[]).map((x:any)=>Number(x)).filter((id:number)=>Number.isInteger(id)&&id>0))].slice(0,500);
  if(!ids.length)throw new Error("Selecione ao menos um B.O. para validar.");

  const {data:selectedRows,error:selectedError}=await db.from("ct_ops_bo_occurrences")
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
    const {data:officials,error:officialError}=await db.from("ct_ops_bo_occurrences")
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
  const values={status:"validated",validation_comment:null,validated_by:user.id,validated_by_name:user.display_name||null,source_validated_by:user.source_app_user_id||null,validated_at:now,updated_at:now};
  const {data,error}=await db.from("ct_ops_bo_occurrences")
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
    let query=db.from("ct_ops_bo_occurrences").select(occurrenceSelect).eq("status","validated").neq("record_kind","turn_c_origin").gte("occurrence_date",cutoff).order("occurrence_date",{ascending:true}).order("id",{ascending:true}).range(from,from+499);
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



const recountNorm=(v:any)=>String(v??"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/\s+/g," ").trim();
const recountCode=(v:any)=>String(v??"").trim().replace(/\.0+$/,"").replace(/^0+(?=\d)/,"");
function countFields(instruction:any){
 const s=recountNorm(instruction);
 if(s==="tudo")return ["pallets","layers","boxes","units"];
 if(s==="un"||s==="unidade"||s==="unidades")return ["units"];
 if(s==="pallet"||s==="palete")return ["pallets"];
 if(/^(?:pallet|palete) \+ un$/.test(s))return ["pallets","units"];
 if(/^l e cx(?: \+ un)?$/.test(s))return s.includes("+")?["layers","boxes","units"]:["layers","boxes"];
 throw fail("Instrução de recontagem não reconhecida: "+instruction);
}
function validateItems(items:any[]){
 if(!Array.isArray(items)||!items.length||items.length>2000)throw fail("Selecione de 1 a 2.000 produtos.");
 const keys=new Set();
 return items.map((r:any,i:number)=>{
  const sku=recountCode(r.sku_code),sheet=String(r.source_sheet||"").trim(),row=Number(r.source_row),instruction=String(r.instruction||"").trim();
  if(!/^\d{1,12}$/.test(sku)||!sheet||sheet.length>80||!Number.isSafeInteger(row)||row<1)throw fail("Linha "+(i+1)+": código ou origem inválida.");
  countFields(instruction);const key=sheet+"|"+row;if(keys.has(key))throw fail("Linha de origem repetida.");keys.add(key);
  const clean=(v:any,max:number)=>String(v??"").trim().slice(0,max);
  return {source_sheet:sheet,source_row:row,sku_code:sku,sku_name:clean(r.sku_name,300),unit_text:clean(r.unit_text,40),instruction,source_difference:clean(r.source_difference,100),source_frozen:clean(r.source_frozen,100),source_recount:clean(r.source_recount,100),source_ok:r.source_ok===true};
 });
}
function validateCount(input:any,instruction:any,complete=false){
 const allowed=countFields(instruction),out:any={};
 for(const key of ["pallets","layers","boxes","units"]){
  const value=input[key];
  if(!allowed.includes(key)){out[key]=null;continue;}
  if(value===""||value==null){if(complete)throw fail("Preencha todos os campos solicitados, inclusive zero.");out[key]=null;continue;}
  const n=Number(value);if(!Number.isSafeInteger(n)||n<0||n>10000000)throw fail("Informe quantidades inteiras, a partir de zero.");
  out[key]=n;
 }
 return out;
}
const validId=(v:any)=>/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(v||""));
const today=()=>new Intl.DateTimeFormat("en-CA",{timeZone:"America/Sao_Paulo",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
async function getConciliationBatch(id:string,user:any){
 const {data:batch,error}=await db.from("ct_ops_stock_recount_batches").select("*").eq("id",id).eq("reference_date",today()).maybeSingle();
 if(error)throw error;if(!batch||(!user.can_manage&&batch.status==="draft"))throw fail("Recontagem não encontrada.",404);return batch;
}
async function maybeRunRecountCleanup(){
 const {data:config,error}=await db.from("ct_ops_runtime_config").select("recount_cleanup_enabled").eq("singleton",true).maybeSingle();
 if(error)throw error;
 if(config?.recount_cleanup_enabled){const {error:cleanupError}=await db.rpc("ct_ops_stock_recount_cleanup");if(cleanupError)throw cleanupError;}
}
async function handleConciliation(req:Request,body:any,action:string){
 let user:any;
 if(req.headers.has("x-bo-token")){
  user=await requireBoSession(req);if(!user)return json(req,{error:"Sessão inválida ou expirada."},401);
  user={...user,can_manage:false,is_conferencer:true};
 }else{
  user=await getControlTowerIdentity(req,"conciliacao");
  if(!user)return json(req,{error:"Sessão do Control Tower inválida ou sem acesso à Conciliação."},401);
  user={...user,can_manage:user.can_manage_conciliation===true,is_conferencer:false};
 }
 await maybeRunRecountCleanup();
 if(action==="list"){
  let query=db.from("ct_ops_stock_recount_batches").select("id,reference_date,title,source_filename,kind,status,revision,created_at").eq("reference_date",today()).order("created_at",{ascending:false}).limit(100);
  if(!user.can_manage)query=query.neq("status","draft");
  const {data,error}=await query;if(error)throw error;
  const ids=(data||[]).map((x:any)=>x.id);let progress:any[]=[];
  if(ids.length){const {data:values,error:pe}=await db.from("ct_ops_stock_recount_progress").select("*").in("batch_id",ids);if(pe)throw pe;progress=values||[];}
  return json(req,{can_manage:user.can_manage===true,conferencer_id:user.is_conferencer?user.id:null,batches:(data||[]).map((batch:any)=>{const p=progress.find((x:any)=>x.batch_id===batch.id);return {...batch,item_count:p?.item_count||0,completed_count:p?.completed_count||0};})});
 }
 if(action==="create"){
  if(!user.can_manage)throw fail("Somente Controle ou ADM.",403);
  const date=String(body.reference_date||"");if(date!==today())throw fail("A conciliação deve ser da data de hoje.");
  const kind=String(body.kind||"");if(!["CHEIO","CHEIO1","CHEIO2","DEVOLUCAO"].includes(kind))throw fail("Selecione Cheio, Cheio 1, Cheio 2 ou Devolução.");
  const items=validateItems(body.items||[]);
  const payload={items,kind,reference_date:date,title:String(body.title||"Recontagem de estoque").trim().slice(0,160),filename:String(body.filename||"Recontagem.xlsx").slice(0,200),source_hash:await sha256(JSON.stringify(items))};
  const {data,error}=await db.rpc("ct_ops_stock_recount_write",{p_action:"create",p_body:payload,p_app_user:user.id,p_conferencer:null});
  if(error)throw Object.assign(new Error(error.code==="23505"?"Esta lista já foi importada nesta data. Abra a contagem existente.":error.message),{status:error.code==="23505"?409:400});
  return json(req,{batches:data},201);
 }
 if(!validId(body.batch_id))throw fail("Recontagem inválida.");
 const batch=await getConciliationBatch(body.batch_id,user);
 if(action==="detail"){
  const safeItem="id,batch_id,source_sheet,source_row,sku_code,sku_name,unit_text,instruction,pallets,layers,boxes,units,status,revision,round,counted_by,counted_at,completed_at,comments,return_note,conferencer:ct_ops_bo_conferencers(display_name)";
  const items:any[]=[];
  for(let offset=0;;offset+=1000){
   const extra=user.can_manage?",source_difference,source_frozen,source_recount,source_ok":"";
   const {data,error}=await db.from("ct_ops_stock_recount_items").select(safeItem+extra).eq("batch_id",batch.id).order("source_sheet").order("source_row").range(offset,offset+999);
   if(error)throw error;items.push(...(data||[]));if((data||[]).length<1000)break;
  }
  return json(req,{batch,items,can_manage:user.can_manage===true,conferencer_id:user.is_conferencer?user.id:null});
 }
 const payload:any={batch_id:batch.id};
 if(action==="save_list"){
  if(!user.is_conferencer)throw fail("Conte pelo portal dos conferentes.",403);
  if(!Array.isArray(body.entries)||!body.entries.length||body.entries.length>2000)throw fail("Nenhuma contagem para salvar.");
  const ids=new Set<string>();for(const e of body.entries){if(!validId(e.item_id)||!Number.isSafeInteger(e.revision)||ids.has(e.item_id))throw fail("Produto ou versão inválidos.");ids.add(e.item_id);}
  const rows:any[]=[];
  for(let offset=0;;offset+=1000){const {data,error}=await db.from("ct_ops_stock_recount_items").select("id,instruction").eq("batch_id",batch.id).order("id").range(offset,offset+999);if(error)throw error;rows.push(...(data||[]));if((data||[]).length<1000)break;}
  payload.entries=body.entries.map((e:any)=>{const item=rows.find((x:any)=>x.id===e.item_id);if(!item)throw fail("Produto fora desta recontagem.");const counts=validateCount(e.counts||{},item.instruction,false);return{item_id:e.item_id,revision:e.revision,counts,complete:countFields(item.instruction).every((k:string)=>counts[k]!=null),comments:String(e.comments||"").slice(0,1000)};});
 }else if(action==="save_item"){
  if(!user.is_conferencer)throw fail("Conte pelo portal dos conferentes.",403);
  if(!validId(body.item_id)||!Number.isSafeInteger(body.revision))throw fail("Produto ou versão inválidos.");
  const {data:item,error}=await db.from("ct_ops_stock_recount_items").select("instruction").eq("id",body.item_id).eq("batch_id",batch.id).maybeSingle();if(error)throw error;if(!item)throw fail("Produto não encontrado.",404);
  payload.item_id=body.item_id;payload.revision=body.revision;payload.complete=body.complete===true;payload.counts=validateCount(body.counts||{},item.instruction,payload.complete);payload.comments=String(body.comments||"").slice(0,1000);
 }else{
  if(!user.can_manage)throw fail("Somente Controle ou ADM.",403);
  if(!["publish","return_items","close"].includes(action))throw fail("Ação inválida.");
  if(!Number.isSafeInteger(body.revision))throw fail("Versão inválida.");
  payload.revision=body.revision;
  if(action==="return_items"){if(!Array.isArray(body.item_ids)||!body.item_ids.length||body.item_ids.length>2000||body.item_ids.some((id:any)=>!validId(id)))throw fail("Selecione os produtos.");payload.item_ids=[...new Set(body.item_ids)];payload.note=String(body.note||"").trim().slice(0,1000);if(!payload.note)throw fail("Informe a orientação para recontar.");}
 }
 const {data,error}=await db.rpc("ct_ops_stock_recount_write",{p_action:action,p_body:payload,p_app_user:user.is_conferencer?null:user.id,p_conferencer:user.is_conferencer?user.id:null});
 if(error)throw Object.assign(new Error(error.message),{status:error.code==="42501"?403:["40001","23505"].includes(error.code)?409:400});
 return json(req,{ok:true,result:{id:data.id,status:data.status,revision:data.revision}});
}


const PORTAL_BO_ACTIONS=new Set(["catalog_search","employee_search","submit","my_occurrences","confront_queue","confront_submit","confront_group_submit","resubmit","update_occurrence","delete_occurrence"]);
async function handlePortalBO(req:Request,body:any,action:string){
 const conferencer=await requireBoSession(req);if(!conferencer)return json(req,{error:"PIN expirado. Identifique-se novamente."},401);
 if(action==="catalog_search"){
  const search=cleanSearch(body?.query);if(!search)return json(req,{items:[]});
  const fields="sku_code,sku_name,factor_hecto,factor_hecto_commercial,average_cost";
  const requests:any[]=[db.from("ct_ops_product_catalog").select(fields).ilike("sku_name","%"+search+"%").limit(15)];
  if(/^\d+$/.test(search))requests.unshift(db.from("ct_ops_product_catalog").select(fields).ilike("sku_code",search+"%").limit(15));
  const results=await Promise.all(requests);for(const result of results)if(result.error)throw result.error;
  const seen=new Set(),items:any[]=[];for(const result of results)for(const item of result.data||[]){if(!seen.has(item.sku_code)){seen.add(item.sku_code);items.push(item);if(items.length===20)break;}}
  return json(req,{items});
 }
 if(action==="employee_search"){
  const search=cleanSearch(body?.query);if(search.length<2)return json(req,{employees:[]});
  const {data,error}=await db.from("ct_ops_bo_employee_directory").select("employee_name,job_title,shift").eq("active",true).ilike("employee_name","%"+search+"%").order("employee_name").limit(15);
  if(error)throw error;return json(req,{employees:data||[]});
 }
 if(action==="submit")return json(req,{occurrence:await createOccurrence(conferencer,body)},201);
 if(action==="my_occurrences")return json(req,{occurrences:await myOccurrences(conferencer)});
 if(action==="confront_queue")return json(req,{occurrences:await confrontQueue()});
 if(action==="confront_group_submit")return json(req,{result:await submitGrouped(db,conferencer,body)},201);
 if(["confront_submit","update_occurrence","resubmit","delete_occurrence"].includes(action)){
  const recordId=Number(body.source_id||body.id);
  const {data:reserved,error}=await db.from("ct_ops_bo_confront_list_sources").select("source_id,list:ct_ops_bo_confront_lists(status)").eq("source_id",recordId).maybeSingle();
  if(error)throw error;if(reserved?.list?.status==="pending")throw fail("Este B.O. está em confronto agrupado, aguardando o Controle.",409);
 }
 if(action==="confront_submit")return json(req,{occurrence:await createConfrontation(conferencer,body)},201);
 if(action==="resubmit"||action==="update_occurrence")return json(req,{occurrence:await updateOccurrence(conferencer,body)});
 if(action==="delete_occurrence")return json(req,{occurrence:await cancelOccurrence(conferencer,body)});
 return json(req,{error:"Ação de Portal B.O. não reconhecida."},400);
}
async function handleBOControl(req:Request,body:any,action:string){
 const user=await getControlTowerIdentity(req,"bo");if(!user)return json(req,{error:"Sessão inválida ou sem acesso ao B.O. Digital."},401);
 if(action==="permissions")return json(req,{can_validate:user.can_validate_bo===true,can_manage_pins:false,can_delete:user.can_cancel_bo===true,user:{display_name:user.display_name,role:user.role}});
 if(action==="admin_delete_occurrence"){
  if(!user.can_cancel_bo)return json(req,{error:"Cancelamento não permitido para este usuário."},403);
  const id=Number(body?.id);if(!Number.isInteger(id)||id<=0)throw fail("B.O. inválido.");
  const {data:selected,error:se}=await db.from("ct_ops_bo_occurrences").select("id,bo_number,record_kind,source_occurrence_id,status").eq("id",id).maybeSingle();
  if(se)throw se;if(!selected)throw fail("B.O. não encontrado.",404);
  const logicalId=selected.record_kind==="turn_a_confront"&&selected.source_occurrence_id?Number(selected.source_occurrence_id):Number(selected.id);
  const {data:logical,error:le}=await db.from("ct_ops_bo_occurrences").select("id,bo_number,record_kind,status").eq("id",logicalId).maybeSingle();
  if(le)throw le;if(!logical)throw fail("B.O. de origem não encontrado.",404);
  const now=new Date().toISOString();
  if(logical.record_kind==="turn_c_origin"){
   const {error}=await db.from("ct_ops_bo_occurrences").update({status:"cancelled",cancelled_at:now,updated_at:now}).eq("source_occurrence_id",logicalId).eq("record_kind","turn_a_confront").neq("status","cancelled");
   if(error)throw error;
  }
  const {data:cancelled,error:ce}=await db.from("ct_ops_bo_occurrences").update({status:"cancelled",cancelled_at:now,updated_at:now}).eq("id",logicalId).neq("status","cancelled").select("id,bo_number,status").maybeSingle();
  if(ce)throw ce;
  const {error:ae}=await db.from("ct_ops_admin_delete_audit").insert({module:"BO",entity_type:"bo_occurrence",entity_id:String(logicalId),reference:logical.bo_number,deleted_by:user.id,source_deleted_by:user.source_app_user_id||null});
  if(ae)throw ae;
  return json(req,{ok:true,reference:logical.bo_number,occurrence:cancelled||logical});
 }
 if(action==="dashboard")return json(req,await dashboard(body));
 if(action==="export")return json(req,await validatedForExport(body));
 if(action==="confront_group_pending"){
  if(!user.can_validate_bo)return json(req,{error:"Acesso restrito ao Controle."},403);
  const {data,error}=await db.from("ct_ops_bo_confront_lists").select("*").eq("status","pending").order("created_at");if(error)throw error;return json(req,{lists:data||[]});
 }
 if(!user.can_validate_bo)return json(req,{error:"Acesso restrito ao Controle."},403);
 if(action==="confront_group_resolve")return json(req,{result:await resolveGrouped(db,user,body)});
 if(action==="review")return json(req,{occurrence:await reviewOccurrence(user,body)});
 if(action==="bulk_validate")return json(req,await bulkValidateOccurrences(user,body));
 return json(req,{error:"Ação de Controle B.O. não reconhecida."},400);
}


function isSnapshotObject(value:any){
 return !!value&&typeof value==="object"&&!Array.isArray(value);
}
function snapshotArray(value:any,max:number,label:string){
 if(!Array.isArray(value)||value.length>max)throw fail(label+" inválido ou acima do limite.");
 return value;
}
async function requireBoSnapshotManager(req:Request){
 const user=await getControlTowerIdentity(req,"bo");
 if(!user||user.can_validate_bo!==true||!["admin","operator"].includes(user.role)){
  throw fail("Acesso à sincronização de B.O. não autorizado.",403);
 }
 return user;
}
async function callBoSnapshotRpc(req:Request,fn:string,args:any){
 const {data,error}=await db.rpc(fn,args);
 if(error){
  const status=error.code==="42501"?403:["40001","23505","23503"].includes(error.code)?409:400;
  throw Object.assign(new Error(error.message),{status});
 }
 return json(req,{ok:true,result:data});
}
async function handleBoDashboardSnapshotSync(req:Request,body:any){
 const user=await requireBoSnapshotManager(req);
 const occurrences=snapshotArray(body.occurrences,1500,"Ocorrências do dashboard");
 const items=snapshotArray(body.items,6000,"Itens do dashboard");
 const actorMap=snapshotArray(body.actor_map??[],500,"Mapa de usuários");
 for(const row of occurrences){
  if(!isSnapshotObject(row)||!Number.isSafeInteger(Number(row.id))||Number(row.id)<=0){
   throw fail("Há ocorrência inválida no snapshot do dashboard.");
  }
 }
 for(const row of items){
  if(!isSnapshotObject(row)||!Number.isSafeInteger(Number(row.id))||Number(row.id)<=0||
     !Number.isSafeInteger(Number(row.occurrence_id))||Number(row.occurrence_id)<=0){
   throw fail("Há item inválido no snapshot do dashboard.");
  }
 }
 for(const row of actorMap){
  if(!isSnapshotObject(row)||typeof row.legacy_app_user_id!=="string"||
     !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(row.legacy_app_user_id)){
   throw fail("Mapa de usuários inválido.");
  }
 }
 return await callBoSnapshotRpc(req,"ct_ops_bo_sync_dashboard_snapshot",{
  p_occurrences:occurrences,p_items:items,p_actor_map:actorMap,p_app_user:user.id
 });
}
async function handleBoGroupSnapshotSync(req:Request,body:any){
 const user=await requireBoSnapshotManager(req);
 const snapshot=body.snapshot;
 if(!isSnapshotObject(snapshot))throw fail("Snapshot de confronto inválido.");
 snapshotArray(snapshot.occurrences,1000,"Ocorrências do confronto");
 snapshotArray(snapshot.items,4000,"Itens do confronto");
 snapshotArray(snapshot.source_links,500,"Vínculos do confronto");
 return await callBoSnapshotRpc(req,"ct_ops_bo_sync_group_snapshot",{
  p_snapshot:snapshot,p_app_user:user.id
 });
}
async function handleBoPendingGroupsSnapshotSync(req:Request,body:any){
 const user=await requireBoSnapshotManager(req);
 const snapshot=body.snapshot;
 if(!isSnapshotObject(snapshot))throw fail("Snapshot de confrontos pendentes inválido.");
 snapshotArray(snapshot.lists,1000,"Listas de confronto pendentes");
 snapshotArray(snapshot.source_links,5000,"Vínculos dos confrontos pendentes");
 return await callBoSnapshotRpc(req,"ct_ops_bo_sync_pending_groups_snapshot",{
  p_snapshot:snapshot,p_app_user:user.id
 });
}

async function handleShadowReadLog(req:Request,body:any){
 const module=body.module;
 if(module!=="bo"&&module!=="conciliacao")return json(req,{error:"Módulo inválido."},400);
 const user=await getControlTowerIdentity(req,module);
 if(!user)return json(req,{error:"Sessão sem acesso ao módulo."},403);
 const action=String(body.source_action||"");
 const allowed=module==="bo"?["permissions","dashboard","confront_group_pending"]:["list","detail"];
 if(!allowed.includes(action))return json(req,{error:"Ação de comparação não permitida."},400);
 const matched=body.matched===true;
 console.log("CT_SHADOW_READ_CANARY",{
  module,action,matched,
  legacy_count:Number(body.legacy_count)||0,
  shadow_count:Number(body.shadow_count)||0,
  difference_count:Number(body.difference_count)||0,
  comparison_status:String(body.comparison_status||"completed").slice(0,32)
 });
 return json(req,{ok:true,recorded:true});
}


async function handleConciliationSnapshotSync(req:Request,body:any){
 const user=await getControlTowerIdentity(req,"conciliacao");
 if(!user||user.can_manage_conciliation!==true)throw fail("Somente Controle ou ADM pode sincronizar a Conciliação.",403);
 const snapshots=body.snapshots;
 const actorMap=body.actor_map;
 if(!Array.isArray(snapshots)||snapshots.length<1||snapshots.length>100)throw fail("Grupo de snapshots inválido.");
 if(!Array.isArray(actorMap)||actorMap.length>500)throw fail("Mapa de usuários inválido.");
 for(const snapshot of snapshots){
  if(!snapshot||typeof snapshot!=="object"||Array.isArray(snapshot))throw fail("Snapshot inválido.");
  const batch=snapshot.batch;
  if(!batch||typeof batch!=="object"||!validId(batch.id))throw fail("Lote sem identificador válido.");
  if(!Array.isArray(snapshot.items)||snapshot.items.length>2000)throw fail("Itens do snapshot inválidos.");
  if(!Array.isArray(snapshot.events)||snapshot.events.length>10000)throw fail("Eventos do snapshot inválidos.");
  for(const row of snapshot.items){
   if(!row||!validId(row.id)||row.batch_id!==batch.id)throw fail("Item fora do lote informado.");
  }
  for(const event of snapshot.events){
   if(!event||!Number.isSafeInteger(Number(event.id))||event.batch_id!==batch.id)throw fail("Evento fora do lote informado.");
  }
 }
 for(const mapping of actorMap){
  if(!mapping||!validId(mapping.legacy_app_user_id)||!validId(mapping.control_tower_user_id))throw fail("Mapeamento de usuário inválido.");
 }
 const {data,error}=await db.rpc("ct_ops_stock_recount_sync_snapshot_group",{
  p_snapshots:snapshots,
  p_actor_map:actorMap,
  p_app_user:user.id,
  p_replace_group:body.replace_group===true
 });
 if(error)throw Object.assign(new Error(error.message),{status:error.code==="42501"?403:400});
 return json(req,{ok:true,result:data});
}


async function handleSyncFailureLog(req:Request,body:any){
 const module=body.module;
 if(module!=="bo"&&module!=="conciliacao")throw fail("Módulo de sincronização inválido.");
 const user=await getControlTowerIdentity(req,module);
 if(!user)throw fail("Sessão sem acesso ao módulo.",403);
 if(module==="bo"&&!user.can_validate_bo&&!user.can_cancel_bo)throw fail("Acesso de sincronização não autorizado.",403);
 if(module==="conciliacao"&&!user.can_manage_conciliation)throw fail("Acesso de sincronização não autorizado.",403);
 const sourceAction=String(body.source_action||"");
 const allowed=module==="bo"
  ? ["dashboard","confront_group_pending","review","bulk_validate","confront_group_resolve","admin_delete_occurrence"]
  : ["list","detail","create","publish","return_items","close"];
 if(!allowed.includes(sourceAction))throw fail("Ação de sincronização não permitida.",403);
 const channels=Array.isArray(body.failed_channels)?body.failed_channels:[];
 const permitted=["legacy_mirror","native_bo","conciliation_snapshot"];
 const failed=[...new Set(channels.map((x:any)=>String(x)).filter((x:string)=>permitted.includes(x)))];
 if(!failed.length)throw fail("Nenhum canal de falha informado.");
 const rawIds=Array.isArray(body.source_record_ids)?body.source_record_ids.slice(0,100):[];
 const ids=rawIds.filter((x:any)=>typeof x==="string"||Number.isSafeInteger(x));
 const safeDetail=("Falha nos canais: "+failed.join(", ")).slice(0,240);
 const {error}=await db.from("ct_ops_sync_log").insert({
  module,
  source_action:sourceAction,
  result:"failed",
  record_counts:{failed_channels:failed.length},
  source_record_ids:ids,
  error_detail:safeDetail,
  synced_by:user.id
 });
 if(error)throw error;
 return json(req,{ok:true,logged:true});
}

const CONCILIATION_ACTIONS=new Set(["list","create","detail","save_list","save_item","publish","return_items","close"]);

function shadowNormalize(value:any):any{
 if(Array.isArray(value))return value.map(shadowNormalize);
 if(value&&typeof value==="object"){
  const ignored=new Set(["updated_at","validated_at","source_validated_by","source_resolved_by","created_by","username"]);
  const out:any={};
  for(const key of Object.keys(value).sort())if(!ignored.has(key))out[key]=shadowNormalize(value[key]);
  return out;
 }
 return value;
}
async function shadowHash(value:any):Promise<string>{
 const bytes=new TextEncoder().encode(JSON.stringify(shadowNormalize(value)));
 const digest=new Uint8Array(await crypto.subtle.digest("SHA-256",bytes));
 return [...digest].map(x=>x.toString(16).padStart(2,"0")).join("");
}
function shadowCount(action:string,value:any):number{
 if(action==="dashboard")return Array.isArray(value?.occurrences)?value.occurrences.length:0;
 if(action==="export")return Number(value?.item_count??value?.pa?.length??0);
 if(action==="confront_group_pending")return Array.isArray(value?.lists)?value.lists.length:0;
 if(action==="my_occurrences"||action==="confront_queue")return Array.isArray(value?.occurrences)?value.occurrences.length:0;
 if(action==="list")return Array.isArray(value?.batches)?value.batches.length:0;
 if(action==="detail")return Array.isArray(value?.items)?value.items.length:0;
 return 0;
}

async function shadowRowsDifference(left:any[],right:any[]):Promise<number>{
 const hasIds=[...left,...right].every((row:any)=>row&&row.id!==undefined&&row.id!==null);
 if(hasIds){
  const [av,bv]=await Promise.all([
   Promise.all(left.map(async(row:any)=>[String(row.id),await shadowHash(row)] as [string,string])),
   Promise.all(right.map(async(row:any)=>[String(row.id),await shadowHash(row)] as [string,string]))
  ]);
  const am=new Map<string,string>(av),bm=new Map<string,string>(bv);
  const ids=new Set([...am.keys(),...bm.keys()]);
  let differences=0;for(const id of ids)if(!am.has(id)||!bm.has(id)||am.get(id)!==bm.get(id))differences++;
  return differences;
 }
 const [ah,bh]=await Promise.all([
  Promise.all(left.map((row:any)=>shadowHash(row))),
  Promise.all(right.map((row:any)=>shadowHash(row)))
 ]);
 const counts=(values:string[])=>{const map=new Map<string,number>();for(const value of values)map.set(value,(map.get(value)||0)+1);return map;};
 const am=counts(ah),bm=counts(bh),keys=new Set([...am.keys(),...bm.keys()]);
 let differences=0;for(const key of keys)differences+=Math.abs((am.get(key)||0)-(bm.get(key)||0));
 return differences;
}
async function shadowDifferenceCount(action:string,left:any,right:any):Promise<number>{
 let differences=0;
 if(action==="dashboard"){
  differences+=await shadowRowsDifference(left?.occurrences||[],right?.occurrences||[]);
  if(await shadowHash({counts:left?.counts,history_cutoff:left?.history_cutoff})!==await shadowHash({counts:right?.counts,history_cutoff:right?.history_cutoff}))differences++;
 }else if(action==="export"){
  differences+=await shadowRowsDifference(left?.pa||[],right?.pa||[]);
  differences+=await shadowRowsDifference(left?.daily||[],right?.daily||[]);
  if(Number(left?.occurrence_count)!==Number(right?.occurrence_count))differences++;
 }else if(action==="confront_group_pending"){
  differences+=await shadowRowsDifference(left?.lists||[],right?.lists||[]);
 }else if(action==="my_occurrences"||action==="confront_queue"){
  differences+=await shadowRowsDifference(left?.occurrences||[],right?.occurrences||[]);
 }else if(action==="list"){
  differences+=await shadowRowsDifference(left?.batches||[],right?.batches||[]);
  if(left?.can_manage!==right?.can_manage||String(left?.conferencer_id||"")!==String(right?.conferencer_id||""))differences++;
 }else if(action==="detail"){
  differences+=await shadowRowsDifference(left?.items||[],right?.items||[]);
  if(await shadowHash(left?.batch)!==await shadowHash(right?.batch))differences++;
  if(left?.can_manage!==right?.can_manage||String(left?.conferencer_id||"")!==String(right?.conferencer_id||""))differences++;
 }
 return differences;
}

async function recordShadowReadSkipped(req:Request, args:any){
 try{
  const principal=args.principal||{};
  const legacyId=principal.kind==="app_user"?String(principal.legacy_app_user_id||""):null;
  const conferencerId=principal.kind==="conferencer"?String(principal.conferencer_id||""):null;
  const validUuid=(v:any)=>typeof v==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
  const {error}=await db.from("ct_ops_shadow_read_log").insert({
   request_id:String(args.requestId),
   module:String(args.module),
   source_action:String(args.action),
   legacy_app_user_id:validUuid(legacyId)?legacyId:null,
   conferencer_id:validUuid(conferencerId)?conferencerId:null,
   matched:null,
   legacy_count:shadowCount(String(args.action),args.legacyResult),
   shadow_count:0,
   difference_count:0,
   comparison_status:"skipped",
   error_detail:String(args.reasonCode||"authorization_skipped").slice(0,120),
   details:{observed_at:String(args.observedAt||""),reason_code:String(args.reasonCode||"authorization_skipped")}
  });
  if(error)console.error("CT_SHADOW_READ_SKIP_LOG_FAILED",{module:args.module,action:args.action,code:error.code});
 }catch(error:any){
  console.error("CT_SHADOW_READ_SKIP_LOG_FAILED",{module:args.module,action:args.action,error_name:error instanceof Error?error.name:"unknown"});
 }
}

async function handleShadowReadInternal(req:Request,body:any){
 const ts=Number(req.headers.get("x-ct-sync-timestamp")||0);
 const signature=req.headers.get("x-ct-sync-signature")||"";
 const payloadB64=String(body.payload_b64||"");
 const {data:verified,error:verifyError}=await db.rpc("ct_ops_verify_shadow_read_signature",{
  p_timestamp:ts,p_payload_b64:payloadB64,p_signature:signature
 });
 if(verifyError||verified!==true)return json(req,{error:"Assinatura interna inválida ou expirada."},401);
 let payload:any;
 try{
  const binary=atob(payloadB64),bytes=Uint8Array.from(binary,(c)=>c.charCodeAt(0));
  payload=JSON.parse(new TextDecoder().decode(bytes));
 }catch{return json(req,{error:"Payload interno inválido."},400);}
 if(!payload||typeof payload!=="object"||Array.isArray(payload))return json(req,{error:"Payload interno inválido."},400);
 const module=String(payload.module||""),action=String(payload.source_action||"");
 const requestId=String(payload.request_id||"");
 const principal=payload.principal||{};
 const params=payload.params&&typeof payload.params==="object"?payload.params:{};
 const legacyResult=payload.legacy_result;
 const allowed={
  bo:["dashboard","export","confront_group_pending","my_occurrences","confront_queue"],
  conciliacao:["list","detail"]
 } as Record<string,string[]>;
 if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId)||
    !allowed[module]?.includes(action)||!legacyResult||typeof legacyResult!=="object"||Array.isArray(legacyResult)){
  return json(req,{error:"Comparação interna fora da lista permitida."},400);
 }
 let appUser:any=null,conferencerId:string|null=null,canManage=false;
 if(principal.kind==="conferencer"){
  conferencerId=String(principal.conferencer_id||"");
  if(!/^[0-9a-f-]{36}$/i.test(conferencerId))return json(req,{error:"Identidade do conferente inválida."},400);
  const {data,error}=await db.from("ct_ops_bo_conferencers").select("id,active").eq("id",conferencerId).eq("active",true).maybeSingle();
  if(error)throw error;if(!data){
   await recordShadowReadSkipped(req,{requestId,module,action,principal,legacyResult,observedAt:payload.observed_at,reasonCode:"conferencer_link_missing_or_inactive"});
   return json(req,{error:"Conferente sem espelho ativo."},403);
  }
  if(module==="bo"&&!["my_occurrences","confront_queue"].includes(action))return json(req,{error:"Ação incompatível com sessão de conferente."},403);
  if(module==="conciliacao"&&!["list","detail"].includes(action))return json(req,{error:"Ação incompatível com sessão de conferente."},403);
 }else if(principal.kind==="app_user"){
  const legacyId=String(principal.legacy_app_user_id||"");
  if(!/^[0-9a-f-]{36}$/i.test(legacyId))return json(req,{error:"Identidade operacional inválida."},400);
  const {data,error}=await db.from("ct_ops_user_module_access").select("user_id,allowed_modules,can_validate_bo,can_manage_conciliation,active,source_link_active")
   .eq("legacy_app_user_id",legacyId).maybeSingle();
  if(error)throw error;
  const skipReason=!data?"module_link_missing":data.active!==true?"module_link_inactive":data.source_link_active!==true?"source_link_inactive":!Array.isArray(data.allowed_modules)?"module_list_invalid":!data.allowed_modules.includes(module)?"module_not_allowed":null;
  if(skipReason){
   await recordShadowReadSkipped(req,{requestId,module,action,principal,legacyResult,observedAt:payload.observed_at,reasonCode:skipReason});
   return json(req,{error:"Usuário sem vínculo ativo para o módulo."},403);
  }
  appUser=data;
  if(module==="bo"&&["dashboard","export","confront_group_pending"].includes(action)&&data.can_validate_bo!==true){
   await recordShadowReadSkipped(req,{requestId,module,action,principal,legacyResult,observedAt:payload.observed_at,reasonCode:"bo_validation_permission_missing"});
   return json(req,{error:"Usuário sem permissão de Controle para leitura do B.O."},403);
  }
  canManage=module==="bo"?data.can_validate_bo===true:data.can_manage_conciliation===true;
 }else return json(req,{error:"Tipo de identidade inválido."},400);
 let shadowResult:any;
 try{
  if(module==="bo"){
   if(action==="dashboard")shadowResult=await dashboard(params);
   else if(action==="export")shadowResult=await validatedForExport(params);
   else if(action==="confront_group_pending"){
    const {data,error}=await db.from("ct_ops_bo_confront_lists").select("*").eq("status","pending").order("created_at");
    if(error)throw error;shadowResult={lists:data||[]};
   }else if(action==="my_occurrences")shadowResult={occurrences:await myOccurrences({id:conferencerId})};
   else if(action==="confront_queue")shadowResult={occurrences:await confrontQueue()};
  }else{
   if(action==="list"){
    let query=db.from("ct_ops_stock_recount_batches")
     .select("id,reference_date,title,source_filename,kind,status,revision,created_at")
     .eq("reference_date",today()).order("created_at",{ascending:false}).limit(100);
    if(!canManage)query=query.neq("status","draft");
    const {data,error}=await query;if(error)throw error;
    const ids=(data||[]).map((x:any)=>x.id);let progress:any[]=[];
    if(ids.length){const {data:rows,error:pe}=await db.from("ct_ops_stock_recount_progress").select("*").in("batch_id",ids);if(pe)throw pe;progress=rows||[];}
    shadowResult={can_manage:canManage,conferencer_id:conferencerId,batches:(data||[]).map((batch:any)=>{const p=progress.find((x:any)=>x.batch_id===batch.id);return {...batch,item_count:p?.item_count||0,completed_count:p?.completed_count||0};})};
   }else{
    if(!validId(params.batch_id))throw fail("Recontagem inválida.");
    const user={can_manage:canManage,is_conferencer:!!conferencerId,id:conferencerId};
    const batch=await getConciliationBatch(params.batch_id,user);
    const safeItem="id,batch_id,source_sheet,source_row,sku_code,sku_name,unit_text,instruction,pallets,layers,boxes,units,status,revision,round,counted_by,counted_at,completed_at,comments,return_note,conferencer:ct_ops_bo_conferencers(display_name)";
    const items:any[]=[];
    for(let offset=0;;offset+=1000){
     const extra=canManage?",source_difference,source_frozen,source_recount,source_ok":"";
     const {data,error}=await db.from("ct_ops_stock_recount_items").select(safeItem+extra).eq("batch_id",batch.id).order("source_sheet").order("source_row").range(offset,offset+999);
     if(error)throw error;items.push(...(data||[]));if((data||[]).length<1000)break;
    }
    shadowResult={batch,items,can_manage:canManage,conferencer_id:conferencerId};
   }
  }
  const comparisonValue=(value:any)=>action==="list"&&Array.isArray(value?.batches)?{...value,batches:[...value.batches].sort((a:any,b:any)=>String(a.id).localeCompare(String(b.id)))}:value;
  const legacyHash=await shadowHash(comparisonValue(legacyResult)),shadowDigest=await shadowHash(comparisonValue(shadowResult));
  const legacyCount=shadowCount(action,legacyResult),targetCount=shadowCount(action,shadowResult);
  const matched=legacyHash===shadowDigest;
  const differenceCount=matched?0:Math.max(1,await shadowDifferenceCount(action,legacyResult,shadowResult));
  const {error:logError}=await db.from("ct_ops_shadow_read_log").insert({
   request_id:requestId,module,source_action:action,
   legacy_app_user_id:appUser?String(principal.legacy_app_user_id):null,
   conferencer_id:conferencerId,
   matched,legacy_count:legacyCount,shadow_count:targetCount,difference_count:differenceCount,
   legacy_hash:legacyHash,shadow_hash:shadowDigest,
   comparison_status:matched?"completed":"mismatch",
   details:{observed_at:String(payload.observed_at||""),filter_summary:payload.filter_summary||{}}
  });
  if(logError)throw logError;
  return json(req,{ok:true,recorded:true,matched,legacy_count:legacyCount,shadow_count:targetCount,difference_count:differenceCount,comparison_status:matched?"completed":"mismatch"});
 }catch(error:any){
  const message=String(error?.message||"Falha na leitura paralela").slice(0,500);
  await db.from("ct_ops_shadow_read_log").insert({
   request_id:requestId,module,source_action:action,
   legacy_app_user_id:appUser?String(principal.legacy_app_user_id):null,
   conferencer_id:conferencerId,
   matched:null,legacy_count:shadowCount(action,legacyResult),shadow_count:0,difference_count:0,
   comparison_status:"error",error_detail:message,
   details:{observed_at:String(payload.observed_at||"")}
  });
  return json(req,{ok:false,recorded:true,error:message,comparison_status:"error"},200);
 }
}


async function handleShadowReadSummary(req:Request){
 let user=await getControlTowerIdentity(req,"bo");
 if(!user)user=await getControlTowerIdentity(req,"conciliacao");
 if(!user||user.role!=="admin")return json(req,{error:"Somente ADM pode consultar a auditoria da migração."},403);
 const {data,error}=await db.rpc("ct_ops_shadow_read_summary",{
  p_since:new Date(Date.now()-30*24*60*60*1000).toISOString()
 });
 if(error)throw error;
 return json(req,{ok:true,window_days:30,summary:data});
}

Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:corsHeaders(req)});
 if(req.method!=="POST")return json(req,{error:"Método não permitido."},405);
 try{
  const body=await readBody(req),action=String(body.action||"");
  if(action==="shadow_read_internal")return await handleShadowReadInternal(req,body);
  if(action==="shadow_read_summary")return await handleShadowReadSummary(req);
  if(!action||action.length>80)throw fail("Ação inválida.");
  if(action==="sync_snapshot_group")return await handleConciliationSnapshotSync(req,body);
  if(action==="sync_bo_pending_groups_snapshot")return await handleBoPendingGroupsSnapshotSync(req,body);
  if(action==="sync_bo_dashboard_snapshot")return await handleBoDashboardSnapshotSync(req,body);
  if(action==="sync_bo_group_snapshot")return await handleBoGroupSnapshotSync(req,body);
  if(action==="sync_failure_log")return await handleSyncFailureLog(req,body);
  if(action==="shadow_read_log")return await handleShadowReadLog(req,body);
  if(CONCILIATION_ACTIONS.has(action))return await handleConciliation(req,body,action);
  if(PORTAL_BO_ACTIONS.has(action))return await handlePortalBO(req,body,action);
  return await handleBOControl(req,body,action);
 }catch(error:any){
  const status=Number(error?.status)||500;
  const message=status>=500?"Não foi possível concluir a operação no Control Tower.":String(error?.message||"Solicitação inválida.");
  console.error("control-tower-operational-api",{status,error_name:error instanceof Error?error.name:"unknown",code:typeof error?.code==="string"?error.code:undefined});
  return json(req,{error:message},status);
 }
});
