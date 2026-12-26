// Importa solo le misure giornaliere ufficiali SiAR CS05; non modifica Open-Meteo.
const response=(body:unknown,status=200)=>Response.json(body,{status,headers:{"Cache-Control":"no-store"}});
const day=(d:Date)=>new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Madrid",year:"numeric",month:"2-digit",day:"2-digit"}).format(d);
function shift(s:string,n:number){const d=new Date(s+"T12:00:00Z");d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);}
function isDate(s:string){return /^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s))&&shift(s,0)===s;}
function numeric(x:unknown){return typeof x==="number"&&Number.isFinite(x)?x:null;}
function constantEqual(a:string,b:string){if(a.length!==b.length)return false;let d=0;for(let i=0;i<a.length;i++)d|=a.charCodeAt(i)^b.charCodeAt(i);return d===0;}
Deno.serve(async req=>{
 if(req.method!=="GET")return response({error:"method"},405);
 const provided=req.headers.get("x-fv-siar-sync")||"";
 if(provided.length!==64)return response({error:"unauthorized"},401);
 const base=Deno.env.get("SUPABASE_URL"),serverKey=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"),token=Deno.env.get("SIAR_TOKEN");
 if(!base||!serverKey||!token)return response({error:"configuration"},503);
 const headers={apikey:serverKey,Authorization:"Bearer "+serverKey};
 try{
  const c=await fetch(base+"/rest/v1/fv_siar_sync_config?id=eq.1&select=secret",{headers,signal:AbortSignal.timeout(10000)});
  if(!c.ok)return response({error:"configuration"},503);
  const conf=await c.json();if(!Array.isArray(conf)||typeof conf[0]?.secret!=="string"||!constantEqual(provided,conf[0].secret))return response({error:"unauthorized"},401);
  const today=day(new Date()),last=shift(today,-1),query=new URL(req.url).searchParams;
  const from=query.get("da")||shift(today,-14),to=query.get("a")||last;
  if(!isDate(from)||!isDate(to)||from<"2026-02-01"||to>last||from>to||shift(from,30)<to)return response({error:"invalid range"},400);
  const url=new URL("https://servicio.mapa.gob.es/siarapi/API/V1/Datos/Diarios/ESTACION");
  url.search=new URLSearchParams({token,Id:"CS05",Fechainicial:from,FechaFinal:to,DatosCalculados:"true"}).toString();
  const res=await fetch(url,{signal:AbortSignal.timeout(25000),redirect:"error"});
  if(!res.ok)return response({error:"SiAR HTTP",upstream_status:res.status},502);
  const body=await res.json();const rows=Array.isArray(body)?body:body&&typeof body==="object"?Object.values(body).find(v=>Array.isArray(v)&&v.some(r=>r&&typeof r==="object"&&"Fecha" in r&&"Estacion" in r)):null;
  if(!rows)return response({error:"SiAR response unexpected"},502);
  const accepted=new Map();let ignored=0;
  for(const r of rows){
   const date=typeof r?.Fecha==="string"?r.Fecha.slice(0,10):"";
   const min=numeric(r?.TempMin),max=numeric(r?.TempMax),rad=numeric(r?.Radiacion);
   if(r?.Estacion!=="CS05"||!isDate(date)||date<from||date>to||min===null||max===null||rad===null||min< -40||max>60||min>max||rad<0||rad>54){ignored++;continue;}
   if(accepted.has(date))return response({error:"duplicate station date"},502);
   // SiAR CS05: velocita in m/s (portale SiAR), conversione in km/h.
   const avg=numeric(r?.VelViento),peak=numeric(r?.VelVientoMax),dir=numeric(r?.DirViento);
   const mean=avg!==null&&avg>=0&&avg<=250/3.6?avg*3.6:null;
   const maxWind=peak!==null&&peak>=0&&peak<=100&&(mean===null||peak*3.6>=mean)?peak*3.6:null;
   const angle=dir!==null&&dir>=0&&dir<=360&&mean!==0?dir%360:null;
   accepted.set(date,{data:date,stazione:"CS05",temp_min_c:min,temp_max_c:max,irradiazione_kwh_m2:rad/3.6,vento_medio_kmh:mean,vento_max_kmh:maxWind,vento_direzione_gradi:angle,aggiornato_il:new Date().toISOString()});
  }
  if(accepted.size){
   const save=await fetch(base+"/rest/v1/fv_meteo_siar?on_conflict=data",{method:"POST",headers:{...headers,"Content-Type":"application/json",Prefer:"resolution=merge-duplicates,return=minimal"},body:JSON.stringify([...accepted.values()]),signal:AbortSignal.timeout(15000)});
   if(!save.ok)return response({error:"archive write",status:save.status},503);
  }
  return response({ok:true,from,to,accepted:accepted.size,ignored});
 }catch{return response({error:"sync unavailable"},502);}
});