/* FV Casa: previsioni separate dall'archivio delle giornate concluse. */
(function(){
  "use strict";
  const firstMonth="2026-01";
  const zone="Europe/Madrid";
  const forecastUrl="https://api.open-meteo.com/v1/forecast?latitude=40.00&longitude=0.02&cell_selection=land&timezone=Europe%2FMadrid&forecast_days=1&daily=temperature_2m_min,temperature_2m_max,sunrise,sunset&hourly=weather_code";
  const historyUrl="https://bstcydrgyspgofckzybl.supabase.co/functions/v1/fv-meteo-app";
  const icons={"Sereno":"☀️","Parzialmente nuvoloso":"🌤️","Coperto":"☁️","Nebbia":"🌫️","Pioggia":"🌧️","Neve":"❄️","Temporale":"⛈️","Variabile":"⇄"};
  const byId=id=>document.getElementById(id);
  const own=(obj,key)=>Object.prototype.hasOwnProperty.call(obj,key);
  const forecastTTL=60*60*1000;
  const historyTTL=15*60*1000;
  let forecastCache=null, forecastPending=false, forecastLastTry=0;
  let historyVersion=0, shownMonth="";
  const historyCache=new Map(), historyPending=new Map();

  function madridDate(){
    const parts=new Intl.DateTimeFormat("en-CA",{timeZone:zone,year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date());
    const part=key=>parts.find(p=>p.type===key)?.value||"";
    return part("year")+"-"+part("month")+"-"+part("day");
  }
  function validNumber(v){
    if(v===null||v===undefined||typeof v==="boolean"||String(v).trim()==="")return null;
    const n=Number(v);
    return Number.isFinite(n)?n:null;
  }
  function fmt(v,decimals=1){
    const n=validNumber(v);
    return n===null?"—":n.toLocaleString("it-IT",{minimumFractionDigits:decimals,maximumFractionDigits:decimals});
  }
  function category(code){
    if(typeof code!=="number"||!Number.isFinite(code))return null;
    if(code===0||code===1)return "Sereno";
    if(code===2)return "Parzialmente nuvoloso";
    if(code===3)return "Coperto";
    if([45,48].includes(code))return "Nebbia";
    if([51,53,55,56,57,61,63,65,66,67,80,81,82].includes(code))return "Pioggia";
    if([71,73,75,77,85,86].includes(code))return "Neve";
    if([95,96,97,99].includes(code))return "Temporale";
    return null;
  }
  function prevailing(times,codes,sunrise,sunset){
    if(!Array.isArray(times)||!Array.isArray(codes)||times.length!==codes.length||!sunrise||!sunset)return null;
    const counts=new Map();
    for(let i=0;i<times.length;i++){
      if(times[i]>=sunrise&&times[i]<sunset){
        const c=category(codes[i]);if(c)counts.set(c,(counts.get(c)||0)+1);
      }
    }
    const max=Math.max(0,...counts.values());
    if(max===0)return null;
    const winners=[...counts].filter(entry=>entry[1]===max).map(entry=>entry[0]);
    return winners.length===1?winners[0]:"Variabile";
  }
  async function fetchJson(url,options={}){
    const ctl=new AbortController();
    const timer=setTimeout(()=>ctl.abort(),12000);
    try{
      const response=await fetch(url,{...options,signal:ctl.signal,cache:"no-store"});
      if(!response.ok)throw new Error("HTTP "+response.status);
      return await response.json();
    } finally {clearTimeout(timer);}
  }
  function renderForecast(data,stale=false){
    const icon=byId("meteoTodayIcon"), condition=byId("meteoTodayCondition"), temps=byId("meteoTodayTemps"), status=byId("meteoTodayStatus");
    if(!icon||!condition||!temps||!status)return;
    const c=data?.condition;
    icon.textContent=own(icons,c)?icons[c]:"—";
    condition.textContent=c||"Previsione non disponibile";
    const low=validNumber(data?.min), high=validNumber(data?.max);
    temps.textContent="Min. "+(low===null?"—":fmt(low,0)+" °C")+" · Max. "+(high===null?"—":fmt(high,0)+" °C");
    status.textContent=stale?" · Ultimo dato non aggiornato":"";
  }
  async function loadForecast(force=false){
    if(!byId("meteoTodayCondition")||forecastPending)return;
    const today=madridDate();
    if(forecastCache&&forecastCache.date!==today){forecastCache=null;renderForecast(null);}
    if(!force&&forecastCache&&Date.now()-forecastCache.at<forecastTTL)return;
    if(!force&&Date.now()-forecastLastTry<5*60*1000)return;
    forecastPending=true;forecastLastTry=Date.now();
    try{
      const forecast=await fetchJson(forecastUrl);
      const daily=forecast?.daily, hourly=forecast?.hourly;
      if(daily?.time?.[0]!==today)throw new Error("Giorno della previsione non valido");
      const condition=prevailing(hourly?.time,hourly?.weather_code,daily?.sunrise?.[0],daily?.sunset?.[0]);
      const min=validNumber(daily?.temperature_2m_min?.[0]),max=validNumber(daily?.temperature_2m_max?.[0]);
      if(!condition||min===null||max===null||min>max)throw new Error("Previsione incompleta");
      if(madridDate()!==today)return;
      forecastCache={date:today,at:Date.now(),condition,min,max};
      renderForecast(forecastCache);
    }catch(error){
      console.warn("Meteo di oggi:",error.message);
      renderForecast(forecastCache?.date===madridDate()?forecastCache:null,!!forecastCache);
    }finally{forecastPending=false;}
  }
  function monthLabel(month){
    return new Intl.DateTimeFormat("it-IT",{month:"long",year:"numeric",timeZone:"UTC"}).format(new Date(month+"-01T12:00:00Z"));
  }
  function updateMonths(){
    const selector=byId("meteoMonth");
    if(!selector)return;
    const latest=madridDate().slice(0,7);
    if(selector.dataset.latest===latest&&selector.options.length)return;
    const previous=selector.value;
    const last=latest.split("-").map(Number);
    let year=last[0],mon=last[1];
    const fragment=document.createDocumentFragment();
    for(;;){
      const value=String(year).padStart(4,"0")+"-"+String(mon).padStart(2,"0");
      if(value<firstMonth)break;
      const option=document.createElement("option");option.value=value;option.textContent=monthLabel(value);
      fragment.append(option);mon--;if(mon===0){year--;mon=12;}
    }
    selector.replaceChildren(fragment);
    selector.dataset.latest=latest;
    selector.value=previous&&[...selector.options].some(o=>o.value===previous)?previous:latest;
  }
  function makeCell(row,value,options={}){
    const cell=document.createElement(options.header?"th":"td");
    if(options.header){cell.scope="row";}
    cell.textContent=value;
    if(options.title){cell.title=options.title;}
    row.append(cell);
    return cell;
  }
  function makePairCell(row,first,second,title){
    const cell=makeCell(row,"",{title});
    cell.className="meteo-pair";
    const top=document.createElement("span"), bottom=document.createElement("span");
    top.textContent=first+"/";
    bottom.textContent=second;
    cell.append(top,bottom);
    return cell;
  }
  function renderHistory(data,stale=false){
    const body=byId("meteoHistoryRows"), scroll=byId("meteoHistoryScroll"), status=byId("meteoHistoryStatus");
    if(!body||!scroll||!status)return;
    const items=data?.dati;
    const fragment=document.createDocumentFragment();
    if(!Array.isArray(items)||!items.length){
      body.replaceChildren();scroll.hidden=true;status.textContent="Nessuna giornata conclusa disponibile.";return;
    }
    let missingWeather=0, missingProduction=0, missingBalance=0, estimated=0;
    let totalProduction=0,totalBalanceCents=0;
    for(const item of items){
      const row=document.createElement("tr"),date=String(item.data||"");
      const measured=item.fonte_misure==="SiAR CS05";
      const fallback=item.fonte_misure==="Open-Meteo";
      const dateCell=makeCell(row,/^\d{4}-\d{2}-\d{2}$/.test(date)?date.slice(8,10)+"/"+date.slice(5,7)+(fallback?"*":""):"—",{header:true});
      dateCell.title=measured?"Temperature e irradiazione misurate: SiAR CS05":fallback?"Temperature e irradiazione stimate: Open-Meteo":"Fonte non disponibile";
      if(fallback)estimated++;
      const c=typeof item.condizioni==="string"&&own(icons,item.condizioni)?item.condizioni:null;
      const iconCell=makeCell(row,"");
      const icon=document.createElement("span");icon.className="meteo-icon";icon.textContent=c?icons[c]:"—";icon.setAttribute("role","img");icon.setAttribute("aria-label",c||"Meteo non disponibile");icon.title=c||"Meteo non disponibile";iconCell.append(icon);
      const low=validNumber(item.temp_min_c),high=validNumber(item.temp_max_c);
      makePairCell(row,fmt(low,1),fmt(high,1),"Temperatura minima / massima (°C)");
      makeCell(row,fmt(item.ore_sole,1));
      makeCell(row,fmt(item.irradiazione_kwh_m2,2));
      makePairCell(row,fmt(item.vento_medio_kmh,1),fmt(item.vento_max_kmh,1),"Vento medio / massimo (km/h)");
      const production=validNumber(item.produzione_fv_kwh);
      makeCell(row,fmt(production,1));
      const balance=typeof getDailyBalanceCents==="function"?getDailyBalanceCents(item,date):null;
      const saldo=balance?.[5];
      const saldoCell=makeCell(row,saldo==null?"—":(saldo>0?"+":saldo<0?"−":"")+fmt(Math.abs(saldo)/100,2),{title:saldo==null?"Dati energetici o parametri economici non disponibili":"Saldo giornaliero stimato, escluso finanziamento"});
      saldoCell.className="meteo-saldo "+(saldo>0?"saldo-positive":saldo<0?"saldo-negative":"saldo-neutral");
      if(saldo==null)missingBalance++;
      else totalBalanceCents+=saldo;
      if(!c||low===null||high===null||validNumber(item.ore_sole)===null||validNumber(item.irradiazione_kwh_m2)===null)missingWeather++;
      if(production===null)missingProduction++;
      else totalProduction+=production;
      fragment.append(row);
    }
    const count=items.length;
    const totalRow=document.createElement("tr");
    totalRow.className="meteo-total";
    const partial=missingProduction>0||missingBalance>0||data.produzione_disponibile===false;
    const totalLabel=makeCell(totalRow,(partial?"Totale parziale":"Totale")+" ("+count+" gg)",{header:true,title:"Somma dei giorni visualizzati; sono esclusi i dati mancanti e le giornate non concluse"});
    totalLabel.colSpan=6;
    makeCell(totalRow,missingProduction===count?"—":fmt(totalProduction,1),{title:"Produzione FV disponibile (kWh)"});
    const totalSaldo=missingBalance===count?null:totalBalanceCents;
    const totalSaldoCell=makeCell(totalRow,totalSaldo===null?"—":(totalSaldo>0?"+":totalSaldo<0?"−":"")+fmt(Math.abs(totalSaldo)/100,2),{title:"Somma dei saldi giornalieri stimati disponibili, escluso finanziamento (€)"});
    totalSaldoCell.className="meteo-saldo "+(totalSaldo>0?"saldo-positive":totalSaldo<0?"saldo-negative":"saldo-neutral");
    fragment.append(totalRow);
    body.replaceChildren(fragment);scroll.hidden=false;
    const messages=[count===1?"1 giorno":count+" giorni"];
    if(estimated)messages.push("Misure stimate: "+estimated);
    if(missingWeather)messages.push("Meteo mancante: "+missingWeather);
    if(data.produzione_disponibile===false)messages.push("Prod. FV non aggiornabile");
    else if(missingProduction)messages.push("Prod. FV non disponibile: "+missingProduction);
    if(missingBalance)messages.push("Saldo non disponibile: "+missingBalance);
    if(stale)messages.push("Ultimi dati disponibili");
    status.textContent=messages.join(" · ");
  }
  function historyRequest(month){
    if(historyPending.has(month))return historyPending.get(month);
    const headers={apikey:SUPABASE_PUBLISHABLE_KEY,Authorization:"Bearer "+SUPABASE_PUBLISHABLE_KEY};
    const request=fetchJson(historyUrl+"?mese="+encodeURIComponent(month),{headers}).then(result=>{
      if(!result?.ok||result.mese!==month||!Array.isArray(result.dati))throw new Error("Archivio non valido");
      historyCache.delete(month);historyCache.set(month,{at:Date.now(),data:result});
      while(historyCache.size>4)historyCache.delete(historyCache.keys().next().value);
      return result;
    }).finally(()=>historyPending.delete(month));
    historyPending.set(month,request);
    return request;
  }
  async function loadHistory(force=false){
    updateMonths();
    const selector=byId("meteoMonth"),body=byId("meteoHistoryRows"),scroll=byId("meteoHistoryScroll"),status=byId("meteoHistoryStatus");
    if(!selector||!selector.value||!status)return;
    const month=selector.value,cached=historyCache.get(month);
    if(!force&&cached&&Date.now()-cached.at<historyTTL&&shownMonth===month)return;
    const version=++historyVersion;
    shownMonth=month;
    if(cached){
      renderHistory(cached.data);
      if(!force&&Date.now()-cached.at<historyTTL)return;
    }else{
      body?.replaceChildren();if(scroll)scroll.hidden=true;status.textContent="Caricamento…";
    }
    try{
      const data=await historyRequest(month);
      if(version!==historyVersion||selector.value!==month)return;
      renderHistory(data);
    }catch(error){
      if(version!==historyVersion||selector.value!==month)return;
      console.warn("Storico meteo:",error.message);
      if(cached)renderHistory(cached.data,true);
      else status.textContent="Archivio meteo non disponibile. Riprova.";
    }
  }
  function historyVisible(){
    const page=byId("pageStorico");return !!page&&!page.hidden;
  }
  document.addEventListener("fv-economic-parameters-changed",()=>{
    const month=byId("meteoMonth")?.value,cached=historyCache.get(month);
    if(cached&&shownMonth===month)renderHistory(cached.data,Date.now()-cached.at>=historyTTL);
  });
  byId("meteoMonth")?.addEventListener("change",()=>loadHistory());
  byId("meteoHistoryRefresh")?.addEventListener("click",()=>loadHistory(true));
  document.querySelectorAll('.nav-item[data-page="Storico"]').forEach(button=>button.addEventListener("click",()=>loadHistory()));
  document.querySelectorAll('.nav-item[data-page="Oggi"]').forEach(button=>button.addEventListener("click",()=>loadForecast()));
  document.querySelectorAll("#pageOggi .refresh-button").forEach(button=>button.addEventListener("click",()=>loadForecast(true)));
  updateMonths();
  loadForecast();
  if(historyVisible())loadHistory();
  setInterval(()=>{if(!document.hidden){loadForecast();if(historyVisible())loadHistory();}},300000);
  document.addEventListener("visibilitychange",()=>{if(!document.hidden){loadForecast();if(historyVisible())loadHistory();}});
  window.addEventListener("online",()=>{loadForecast(true);if(historyVisible())loadHistory(true);});
})();
