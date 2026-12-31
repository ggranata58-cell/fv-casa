const SUPABASE_FUNCTION_URL="https://bstcydrgyspgofckzybl.supabase.co/functions/v1/fv-casa-data";
const SUPABASE_PUBLISHABLE_KEY="sb_publishable_LURu7IVWMgryAlEq6upJKQ_wrTMfBJ6";

const $=id=>document.getElementById(id);

let storicoData=[];
let risparmioData=[];
let andamentoOggi=[];
let storicoPeriodo="mese";
let settingsSyncRequested=false;
let lastUpdateText="—";
const SETTINGS_STORAGE_KEY="fv-casa-economic-parameters-v1";
const DEFAULT_ECONOMIC_PARAMETERS=[
{id:"energia_acquistata",name:"Prezzo energia acquistata",unit:"€/kWh",decimals:6,values:[{date:"2026-02-01",value:0.154852}]},
{id:"energia_immessa",name:"Prezzo energia immessa",unit:"€/kWh",decimals:6,values:[{date:"2026-02-01",value:0.06}]},
{id:"imposta_elettrica",name:"Imposta elettrica",unit:"",decimals:6,values:[{date:"2026-02-01",value:5.112696,unit:"%"},{date:"2026-03-01",value:0.001,unit:"€/kWh"},{date:"2026-05-01",value:5.112696,unit:"%"}]},
{id:"iva",name:"IVA",unit:"%",decimals:2,values:[{date:"2026-02-01",value:21},{date:"2026-03-01",value:10},{date:"2026-05-01",value:21}]},
{id:"potenza_p1",name:"Costo potenza P1",unit:"€/kW/giorno",decimals:6,values:[{date:"2026-02-01",value:0.078179}]},
{id:"potenza_p3",name:"Costo potenza P3",unit:"€/kW/giorno",decimals:6,values:[{date:"2026-02-01",value:0.002047}]},
{id:"alquiler_contador",name:"Alquiler contador",unit:"€/giorno",decimals:6,values:[{date:"2026-02-01",value:0.026786}]},
{id:"bono_social",name:"Bono Social",unit:"€/giorno",decimals:6,values:[{date:"2026-02-01",value:0.019121},{date:"2026-07-01",value:0.024688}]}
];
let economicParameters=loadEconomicParameters();
function cloneEconomicParameters(){return JSON.parse(JSON.stringify(DEFAULT_ECONOMIC_PARAMETERS));}
function loadEconomicParameters(){try{const saved=localStorage.getItem(SETTINGS_STORAGE_KEY);if(saved){const parsed=JSON.parse(saved);if(Array.isArray(parsed)&&parsed.length)return parsed;}}catch(error){console.error("Parametri economici:",error);}return cloneEconomicParameters();}
function saveEconomicParameters(){localStorage.setItem(SETTINGS_STORAGE_KEY,JSON.stringify(economicParameters));document.dispatchEvent(new Event("fv-economic-parameters-changed"));}
function formatParameterValue(parameter,entry){const unit=entry.unit!==undefined?entry.unit:parameter.unit;const decimals=entry.decimals!==undefined?entry.decimals:parameter.decimals;const value=Number(entry.value);if(!Number.isFinite(value))return "—";return value.toLocaleString("it-IT",{minimumFractionDigits:decimals,maximumFractionDigits:decimals})+(unit?" "+unit:"");}
function formatParameterDate(date){if(!date)return "—";const parts=String(date).split("-");return parts.length===3?parts[2]+"/"+parts[1]+"/"+parts[0]:date;}
function sortParameterValues(parameter){parameter.values.sort((a,b)=>String(a.date).localeCompare(String(b.date)));}
function getParameterEntry(id,date=new Date()){const parameter=economicParameters.find(item=>item.id===id);if(!parameter||!Array.isArray(parameter.values))return null;const target=date instanceof Date?date.toISOString().slice(0,10):String(date);const valid=parameter.values.filter(item=>item.date&&item.date<=target).sort((a,b)=>String(a.date).localeCompare(String(b.date)));return valid.length?valid[valid.length-1]:null;}


function formatNumber(value,decimals=3){
  const n=Number(value);
  if(!Number.isFinite(n)) return "—";
  return n.toLocaleString("it-IT",{minimumFractionDigits:decimals,maximumFractionDigits:decimals});
}

function formatKwh(value){
  return Number.isFinite(Number(value)) ? formatNumber(value,1)+" kWh" : "—";
}

function formatKw(value){
  if(value===null||value===undefined||value==="") return "—";
  const n=Number(value);
  return Number.isFinite(n) ? formatNumber(n,3)+" kW" : "—";
}

function formatEuro(value){
  return Number.isFinite(Number(value))
    ? Number(value).toLocaleString("it-IT",{minimumFractionDigits:2,maximumFractionDigits:2})+" €"
    : "—";
}

function formatMonth(value){
  if(!value) return "—";
  const d=new Date(value+"T00:00:00");
  if(Number.isNaN(d.getTime())) return value;
  return d.toLocaleDateString("it-IT",{month:"long",year:"numeric"});
}

function formatTime(iso){
  if(!iso) return "—";
  const d=new Date(iso);
  if(Number.isNaN(d.getTime())) return iso;
  return d.toLocaleTimeString("it-IT",{hour:"2-digit",minute:"2-digit",second:"2-digit"});
}

function setTodayDate(){
  const today=new Date();
  const text=today.toLocaleDateString("it-IT",{weekday:"long",day:"numeric",month:"long",year:"numeric"});
  $("todayDate").textContent=text.charAt(0).toUpperCase()+text.slice(1);
}

function setPage(page){
  const oggi=page==="Oggi";
  const storico=page==="Storico";
  const risparmio=page==="Risparmio";
  const impostazioni=page==="Impostazioni";
  const fattura=page==="Fattura";
  $("pageOggi").hidden=!oggi;
  $("pageStorico").hidden=!storico;
  $("pageRisparmio").hidden=!risparmio;
  $("pageImpostazioni").hidden=!impostazioni;
  $("pageFattura").hidden=!fattura;
  document.querySelectorAll(".nav-item").forEach(button=>{
    button.classList.toggle("active",button.dataset.page===page);
  });
  if(storico) renderHistory(storicoPeriodo);
  if(risparmio) renderSavingsPage();
  if(impostazioni) renderSettings();
}

function isProvisionalMonth(row){
  if(row?.stato!==undefined && row?.stato!==null && String(row.stato).trim()!==""){
    return String(row.stato).toLowerCase()==="provvisorio";
  }
  const month=String(row?.mese||"").slice(0,7);
  return month==="2026-10";
}

function createChart(containerId,rows,series,titleSuffix,formatter=formatNumber){
  const container=$(containerId);
  if(!Array.isArray(rows)||rows.length===0){
    container.innerHTML='<div class="chart-empty">Nessun dato storico disponibile</div>';
    return;
  }
  const valid=rows.filter(row=>Number.isFinite(Number(row.value)));
  if(!valid.length){
    container.innerHTML='<div class="chart-empty">Nessun dato storico disponibile</div>';
    return;
  }
  const max=Math.max(...valid.map(row=>Number(row.value)),0);
  container.innerHTML=valid.map(row=>{
    const value=Number(row.value);
    const width=max>0 ? Math.max(3,(value/max)*100) : 3;
    return `
      <div class="chart-row">
        <span class="chart-label">${row.label}</span>
        <div class="chart-track"><div class="chart-bar ${series}${isProvisionalMonth(row)?" provisional":""}" style="width:${width}%"></div></div>
        <strong class="chart-value">${formatter(value)}</strong>
      </div>
    `;
  }).join("");
  container.dataset.title=titleSuffix;
}

function getHistoryRows(){
  if(storicoPeriodo==="giorno") return [];
  if(!Array.isArray(storicoData)) return [];

  if(storicoPeriodo==="anno"){
    const grouped={};

    storicoData.forEach(row=>{
      if(!row.mese) return;
      const year=String(row.mese).slice(0,4);
      if(!/^\d{4}$/.test(year)) return;

      if(!grouped[year]){
        grouped[year]={produzione:0,consumo:0,immesso:0,prelevato:0};
      }

      grouped[year].produzione+=Number(row.produzione_fv_kwh)||0;
      grouped[year].consumo+=Number(row.consumo_casa_kwh)||0;
      grouped[year].immesso+=Number(row.immesso_rete_kwh)||0;
      grouped[year].prelevato+=Number(row.prelevato_rete_kwh)||0;
    });

    return Object.entries(grouped)
      .sort((a,b)=>a[0].localeCompare(b[0]))
      .map(([label,v])=>({label,...v}));
  }

  return [...storicoData]
    .sort((a,b)=>new Date(a.mese+"T00:00:00")-new Date(b.mese+"T00:00:00"))
    .map(row=>({
      label:formatMonth(row.mese),
      produzione:Number(row.produzione_fv_kwh)||0,
      consumo:Number(row.consumo_casa_kwh)||0,
      immesso:Number(row.immesso_rete_kwh)||0,
      prelevato:Number(row.prelevato_rete_kwh)||0
    }));
}

function getSavingsRows(){
  if(storicoPeriodo==="giorno") return [];
  if(!Array.isArray(risparmioData)) return [];

  if(storicoPeriodo==="anno"){
    const grouped={};

    risparmioData.forEach(row=>{
      if(!row.mese) return;
      const year=String(row.mese).slice(0,4);
      if(!/^\d{4}$/.test(year)) return;

      if(!grouped[year]){
        grouped[year]={
          risparmio_fv:0,
          risparmio_netto:0,
          risparmio_netto_cumulato:0,
          ultimo_mese:"",
          stato:"definitivo"
        };
      }

      grouped[year].risparmio_fv+=Number(row.risparmio_fv)||0;
      grouped[year].risparmio_netto+=Number(row.risparmio_netto)||0;

      if(isProvisionalMonth(row)) grouped[year].stato="provvisorio";

      if(!grouped[year].ultimo_mese || String(row.mese)>grouped[year].ultimo_mese){
        grouped[year].ultimo_mese=String(row.mese);
        grouped[year].risparmio_netto_cumulato=Number(row.risparmio_netto_cumulato)||0;
      }
    });

    return Object.entries(grouped)
      .sort((a,b)=>a[0].localeCompare(b[0]))
      .map(([label,v])=>({label,...v}));
  }

  return [...risparmioData]
    .sort((a,b)=>new Date(a.mese+"T00:00:00")-new Date(b.mese+"T00:00:00"))
    .map(row=>({
      label:formatMonth(row.mese),
      risparmio_fv:Number(row.risparmio_fv)||0,
      risparmio_netto:Number(row.risparmio_netto)||0,
      risparmio_netto_cumulato:Number(row.risparmio_netto_cumulato)||0,
      stato:isProvisionalMonth(row)?"provvisorio":"definitivo"
    }));
}

function renderHistory(period=storicoPeriodo){
  storicoPeriodo=period;
  document.querySelectorAll(".period-button").forEach(button=>{
    button.classList.toggle("active",button.dataset.period===period);
  });

  const noDailyMessage='<div class="chart-empty">Storico giornaliero non disponibile</div>';

  if(period==="giorno"){
    $("productionChart").innerHTML=noDailyMessage;
    $("savingsChart").innerHTML=noDailyMessage;
    return;
  }

  const rows=getHistoryRows();

  createChart("productionChart",rows.map(row=>({label:row.label,value:row.produzione})),"chart-production","Produzione",formatKwh);

  const savingsRows=getSavingsRows();

  if(savingsRows.length){
    const values=savingsRows.map(row=>Number(row.risparmio_fv)||0);
    const max=Math.max(...values,0);

    $("savingsChart").innerHTML=savingsRows.map(row=>{
      const value=Number(row.risparmio_fv)||0;
      const width=max>0 ? Math.max(3,(value/max)*100) : 3;

      return `
        <div class="chart-row">
          <span class="chart-label">${row.label}</span>
          <div class="chart-track"><div class="chart-bar savings ${row.stato==="provvisorio"?"provisional":""}" style="width:${width}%"></div></div>
          <strong class="chart-value">${formatEuro(value)}</strong>
        </div>
      `;
    }).join("");
  }else{
    $("savingsChart").innerHTML='<div class="chart-empty">Nessun dato storico disponibile</div>';
  }
}

function renderTodayChart(rows){
  const container=$("todayChart");
  if(!container)return;

  const valid=(Array.isArray(rows)?rows:[]).filter(row=>
    row &&
    row.rilevazione_at &&
    Number.isFinite(Number(row.produzione_fv_kw)) &&
    Number.isFinite(Number(row.consumo_casa_kw)) &&
    Number.isFinite(Number(row.prelevio_rete_kw||row.prelevato_rete_kw||row.prelievo_rete_kw))
  );

  if(!valid.length){
    container.innerHTML='<div class="chart-empty">Nessun dato disponibile per oggi</div>';
    return;
  }

  const width=760;
  const height=300;
  const left=48;
  const right=16;
  const top=24;
  const bottom=42;
  const chartWidth=width-left-right;
  const chartHeight=height-top-bottom;

  const getImport=row=>Number(row.prelevio_rete_kw||row.prelevato_rete_kw||row.prelievo_rete_kw)||0;
  const values=[];
  valid.forEach(row=>{
    values.push(Number(row.produzione_fv_kw)||0,Number(row.consumo_casa_kw)||0,getImport(row));
  });

  const maxValue=Math.max(...values,0);
  const yMax=maxValue>0?Math.ceil(maxValue*1.1*10)/10:1;

  const x=index=>valid.length===1
    ? left+chartWidth/2
    : left+(index/(valid.length-1))*chartWidth;

  const y=value=>top+chartHeight-(Math.max(0,Number(value))/yMax)*chartHeight;

  const pathFor=key=>valid.map((row,index)=>{
    const value=key==="prelievo_rete_kw"?getImport(row):Number(row[key])||0;
    return (index===0?"M":"L")+x(index).toFixed(2)+" "+y(value).toFixed(2);
  }).join(" ");

  const grid=[];
  for(let n=0;n<=4;n++){
    const value=(yMax/4)*n;
    const yy=y(value);
    grid.push('<line x1="'+left+'" y1="'+yy+'" x2="'+(width-right)+'" y2="'+yy+'" class="today-chart-grid"></line>');
    grid.push('<text x="'+(left-8)+'" y="'+(yy+4)+'" text-anchor="end" class="today-chart-axis">'+formatNumber(value,1)+'</text>');
  }

  const labels=[];
  const labelCount=Math.min(6,valid.length);
  for(let n=0;n<labelCount;n++){
    const index=labelCount===1?0:Math.round((n/(labelCount-1))*(valid.length-1));
    labels.push('<text x="'+x(index)+'" y="'+(height-14)+'" text-anchor="middle" class="today-chart-axis">'+formatTime(valid[index].rilevazione_at).slice(0,5)+'</text>');
  }

  container.innerHTML=
    '<div class="today-chart-legend">'+
      '<span><i class="legend-production"></i>Produzione</span>'+
      '<span><i class="legend-consumption"></i>Consumo</span>'+
      '<span><i class="legend-import"></i>Prelievo</span>'+
    '</div>'+
    '<div class="today-chart-wrap">'+
      '<svg class="today-chart-svg" viewBox="0 0 '+width+' '+height+'" role="img" aria-label="Andamento di oggi">'+
        grid.join("")+
        labels.join("")+
        '<path d="'+pathFor("produzione_fv_kw")+'" class="today-line production"></path>'+
        '<path d="'+pathFor("consumo_casa_kw")+'" class="today-line consumption"></path>'+
        '<path d="'+pathFor("prelievo_rete_kw")+'" class="today-line import"></path>'+
      '</svg>'+
    '</div>';
}

function calcolaRisparmioOggi(produzioneOggi,immessoOggi){
  const autoconsumoOggi=Math.max(0,(Number(produzioneOggi)||0)-(Number(immessoOggi)||0));
  const prezzoAcquisto=getParameterEntry("energia_acquistata")?.value??0.154852;
  const prezzoImmissione=getParameterEntry("energia_immessa")?.value??0.06;
  return autoconsumoOggi*prezzoAcquisto+(Number(immessoOggi)||0)*prezzoImmissione;
}

function renderSavingsPage(){
  const produzioneOggi=Number($("produzioneKwh").textContent.replace(",", "."))||0;
  const immessoOggi=Number($("immessoKwh").textContent.replace(" kWh","").replace(",", "."))||0;
  const risparmioOggi=calcolaRisparmioOggi(produzioneOggi,immessoOggi);

  $("pageRisparmioOggi").textContent=formatEuro(risparmioOggi);

  const currentYear=String(new Date().getFullYear());
  const selector=$("savingsYear");
  const years=[...new Set([currentYear,...risparmioData.map(r=>String(r.mese).slice(0,4)).filter(y=>/^\d{4}$/.test(y))])].sort().reverse();
  const selected=selector.value||currentYear;
  selector.innerHTML=years.map(y=>'<option value="'+y+'">'+y+'</option>').join("");
  selector.value=years.includes(selected)?selected:currentYear;
  const annual=risparmioData.filter(r=>String(r.mese).slice(0,4)===selector.value).sort((a,b)=>String(b.mese).localeCompare(String(a.mese)));
  $("pageRisparmioOggi").textContent=selector.value===currentYear?formatEuro(risparmioOggi):"—";
  $("pageRisparmioLifetime").textContent=formatEuro(risparmioData.reduce((sum,r)=>sum+(Number(r.risparmio_fv)||0),0));
  const corrente=annual[0]||null;
  ["pageRisparmioMese","pageRisparmioCumulato","pageRisparmioRate","pageRisparmioNetto"].forEach(id=>$(id).textContent="—");
  $("pageRisparmioMese").previousElementSibling.textContent="Ultimo mese disponibile";
  $("savingsTrend").innerHTML='<div class="chart-empty">Nessun dato disponibile</div>';
  $("savingsBreakdown").innerHTML='<div class="chart-empty">Nessun dato disponibile</div>';
  if(corrente){
    const meseDisponibile=formatMonth(corrente.mese);
    $("pageRisparmioMese").previousElementSibling.textContent=isProvisionalMonth(corrente)?"Ultimo mese disponibile (provvisorio)":"Ultimo mese disponibile: "+meseDisponibile;
    $("pageRisparmioMese").textContent=formatEuro(corrente.risparmio_fv);
    const risparmioFvCumulato=annual.reduce((sum,r)=>sum+(Number(r.risparmio_fv)||0),0);
    const rateFinanziamento=annual.reduce((sum,r)=>sum+(r.rata_finanziamento!=null?Number(r.rata_finanziamento)||0:(Number(r.risparmio_fv)||0)-(Number(r.risparmio_netto)||0)),0);
    const risultatoNetto=risparmioFvCumulato-rateFinanziamento;
    $("pageRisparmioCumulato").textContent=formatEuro(risparmioFvCumulato);
    $("pageRisparmioRate").textContent=formatEuro(rateFinanziamento);
    $("pageRisparmioNetto").textContent=formatEuro(risultatoNetto);
  }

  const trend=[...annual].sort((a,b)=>new Date(a.mese+"T00:00:00")-new Date(b.mese+"T00:00:00"));
  const trendContainer=$("savingsTrend");
  if(trend.length){
    const max=Math.max(...trend.map(row=>Number(row.risparmio_fv)||0),0);
    const hasProvisional=trend.some(row=>isProvisionalMonth(row));
    let annualCumulative=0;
    trendContainer.innerHTML=(hasProvisional?'<div class="provisional-note"><span></span> Valori provvisori in rosso, in attesa della fattura Nufri</div>':'')+trend.map(row=>{
      const value=Number(row.risparmio_fv)||0;
      const width=max>0?Math.max(3,(value/max)*100):3;
      const provisional=isProvisionalMonth(row)?" provisional":""; annualCumulative+=value; const cumulato=' <small class="chart-cumulative">Cumulato: '+formatEuro(annualCumulative)+'</small>'; return '<div class="chart-row"><span class="chart-label">'+formatMonth(row.mese)+'</span><div class="chart-track"><div class="chart-bar savings'+provisional+'" style="width:'+width+'%"></div></div><strong class="chart-value">'+formatEuro(value)+cumulato+'</strong></div>';
    }).join("");
  }

  const breakdown=$("savingsBreakdown");
  if(corrente){
    const ordinati=[...annual].sort((a,b)=>String(b.mese).localeCompare(String(a.mese)));
    const ultimoDefinitivo=ordinati.find(row=>!isProvisionalMonth(row));
    const ultimoProvvisorio=ordinati.find(row=>isProvisionalMonth(row));
    let html="";
    if(ultimoDefinitivo){
      html+='<div class="breakdown-period">'+
        '<div class="breakdown-month"><strong>'+formatMonth(ultimoDefinitivo.mese)+'</strong> — ultima fattura</div>'+
        '<div class="breakdown-row"><span>Costo senza impianto FV</span><strong></strong><em>'+formatEuro(Number(ultimoDefinitivo.costo_senza_fv)||0)+'</em></div>'+
        '<div class="breakdown-row"><span>Costo effettivo con impianto FV</span><strong></strong><em>'+formatEuro(Number(ultimoDefinitivo.costo_con_fv)||0)+'</em></div>'+
        '<div class="breakdown-total"><span>Risparmio FV</span><strong></strong><strong>'+formatEuro(Number(ultimoDefinitivo.risparmio_fv)||0)+'</strong></div>'+
        '</div>';
    }
    if(ultimoProvvisorio){
      html+='<div class="breakdown-period breakdown-period-provisional">'+
        '<div class="breakdown-month"><strong>'+formatMonth(ultimoProvvisorio.mese)+'</strong> — mese provvisorio</div>'+
        '<div class="breakdown-row"><span>Costo senza impianto FV</span><strong></strong><em>ND</em></div>'+
        '<div class="breakdown-row"><span>Costo effettivo con impianto FV</span><strong></strong><em>ND</em></div>'+
        '<div class="breakdown-total"><span>Risparmio FV provvisorio</span><strong></strong><strong>'+formatEuro(Number(ultimoProvvisorio.risparmio_fv)||0)+'</strong></div>'+
        '<div class="breakdown-total"><span>Risultato economico netto provvisorio</span><strong></strong><strong>'+formatEuro(Number(ultimoProvvisorio.risparmio_netto)||0)+'</strong></div>'+
        '</div>';
    }
    breakdown.innerHTML=html;
  }
}


function renderSettings(){
  const lastUpdate=lastUpdateText;
  $("settingsLastUpdate").textContent=lastUpdate;
  const container=$("economicSettings"); if(!container)return;
  container.innerHTML=economicParameters.map(function(parameter){
    sortParameterValues(parameter); const current=parameter.values[parameter.values.length-1]; const count=parameter.values.length;
    const history=parameter.values.map(function(entry,index){
      return '<div class="settings-history-row"><span>'+formatParameterDate(entry.date)+'</span><strong>'+formatParameterValue(parameter,entry)+'</strong><button class="settings-edit" type="button" data-action="edit" data-index="'+index+'">Modifica</button>'+(count>1?'<button class="settings-delete" type="button" data-action="delete" data-index="'+index+'">Elimina</button>':'')+'</div>';
    }).join("");
    return '<div class="settings-parameter" data-parameter="'+parameter.id+'"><div class="settings-current"><span class="settings-current-name">'+parameter.name+'</span><strong class="settings-current-value">'+formatParameterValue(parameter,current)+'</strong><small class="settings-current-date">Dal '+formatParameterDate(current.date)+'</small></div><button class="settings-history-toggle" type="button" data-action="history">'+(count>1?"Storico ("+count+")":"Modifica valore")+'</button><div class="settings-history">'+history+'<button class="settings-add" type="button" data-action="add">+ Aggiungi variazione</button><div class="settings-editor" hidden></div></div></div>';
  }).join("");
  container.querySelectorAll("[data-action=history]").forEach(function(button){button.addEventListener("click",function(){button.parentElement.querySelector(".settings-history").classList.toggle("open");});});
  container.querySelectorAll("[data-action=edit]").forEach(function(button){button.addEventListener("click",function(){const parameter=economicParameters.find(function(item){return item.id===button.closest(".settings-parameter").dataset.parameter;});openParameterEditor(parameter,Number(button.dataset.index),button.closest(".settings-history"));});});
  container.querySelectorAll("[data-action=add]").forEach(function(button){button.addEventListener("click",function(){const parameter=economicParameters.find(function(item){return item.id===button.closest(".settings-parameter").dataset.parameter;});openParameterEditor(parameter,-1,button.closest(".settings-history"));});});
  container.querySelectorAll("[data-action=delete]").forEach(function(button){button.addEventListener("click",function(){const parameter=economicParameters.find(function(item){return item.id===button.closest(".settings-parameter").dataset.parameter;});const index=Number(button.dataset.index);if(!parameter||parameter.values.length<=1)return;if(!confirm("Eliminare questa variazione dello storico?"))return;parameter.values.splice(index,1);sortParameterValues(parameter);saveEconomicParameters();renderSettings();renderSavingsPage();});});
}
function openParameterEditor(parameter,index,history){
  const editor=history.querySelector(".settings-editor"); const entry=index>=0?parameter.values[index]:{date:"",value:"",unit:parameter.unit}; editor.hidden=false;
  editor.innerHTML='<label>Decorrenza<input type="date" id="settingsEditDate" value="'+(entry.date||"")+'"></label><label>Valore<input type="number" step="any" id="settingsEditValue" value="'+(entry.value!==undefined?entry.value:"")+'"></label>'+(parameter.id==="imposta_elettrica"?'<label>Unità<input type="text" id="settingsEditUnit" value="'+(entry.unit||"")+'"></label>':'<input type="hidden" id="settingsEditUnit" value="'+(entry.unit||parameter.unit)+'">')+'<div class="settings-editor-actions"><button type="button" class="settings-save">Salva</button><button type="button" class="settings-cancel">Annulla</button></div>';
  editor.querySelector(".settings-save").addEventListener("click",function(){
    const date=editor.querySelector("#settingsEditDate").value; const value=Number(editor.querySelector("#settingsEditValue").value); const unit=editor.querySelector("#settingsEditUnit").value;
    if(!date||!Number.isFinite(value)){alert("Inserisci una data e un valore validi.");return;}
    const newEntry={date:date,value:value,unit:unit||parameter.unit}; if(index>=0)parameter.values[index]=newEntry;else parameter.values.push(newEntry);
    sortParameterValues(parameter);saveEconomicParameters();renderSettings();renderSavingsPage();
  });
  editor.querySelector(".settings-cancel").addEventListener("click",function(){editor.hidden=true;history.classList.remove("open");});
}

function renderMonthly(data){}
function renderNufri(data){}
function renderSavings(data){}


const SUPABASE_AUTH_URL="https://bstcydrgyspgofckzybl.supabase.co/auth/v1";
const NUFri_SAVE_URL="https://bstcydrgyspgofckzybl.supabase.co/functions/v1/nufri-fattura";
const INVOICE_SESSION_KEY="fv-casa-nufri-auth-v1";
let invoicePreviewPayload=null;

function readInvoiceSession(){
  try { return JSON.parse(localStorage.getItem(INVOICE_SESSION_KEY)||"null"); }
  catch { return null; }
}
function writeInvoiceSession(session){
  localStorage.setItem(INVOICE_SESSION_KEY,JSON.stringify(session));
  renderInvoiceAuth();
}
function clearInvoiceSession(){
  localStorage.removeItem(INVOICE_SESSION_KEY);
  renderInvoiceAuth();
}
async function invoiceAuthRequest(path,body){
  const response=await fetch(SUPABASE_AUTH_URL+path,{
    method:"POST",
    headers:{"Content-Type":"application/json","apikey":SUPABASE_PUBLISHABLE_KEY},
    body:JSON.stringify(body),
    cache:"no-store"
  });
  const result=await response.json().catch(()=>({}));
  if(!response.ok) throw new Error(result.msg||result.message||result.error_description||result.error||"Autenticazione non riuscita");
  return result;
}
async function getInvoiceAccessToken(){
  let session=readInvoiceSession();
  if(!session?.access_token) throw new Error("Accedi con email e password prima di salvare.");
  if(Number(session.expires_at||0)<Math.floor(Date.now()/1000)+60){
    if(!session.refresh_token) { clearInvoiceSession(); throw new Error("Sessione scaduta: accedi di nuovo."); }
    try{
      const refreshed=await invoiceAuthRequest("/token?grant_type=refresh_token",{refresh_token:session.refresh_token});
      session={...refreshed,expires_at:Math.floor(Date.now()/1000)+Number(refreshed.expires_in||3600)};
      writeInvoiceSession(session);
    }catch(error){clearInvoiceSession();throw new Error("Sessione scaduta: accedi di nuovo.");}
  }
  return session.access_token;
}
function renderInvoiceAuth(){
  const session=readInvoiceSession();
  const status=$("invoiceAuthStatus");
  const login=$("invoiceLoginForm");
  const logout=$("invoiceLogout");
  const save=$("invoiceSaveButton");
  if(status) status.textContent=session?.access_token ? "Sessione presente. L’utente viene verificato prima del salvataggio." : "Accedi con l’email e la password del tuo account Supabase.";
  if(login) login.hidden=!!session?.access_token;
  if(logout) logout.hidden=!session?.access_token;
  if(save) save.disabled=!session?.access_token||!invoicePreviewPayload;
}
function setupInvoiceAuth(){
  const login=$("invoiceLoginForm");
  if(login) login.addEventListener("submit",async event=>{
    event.preventDefault();
    const button=$("invoiceLoginButton"), status=$("invoiceAuthStatus");
    button.disabled=true; status.textContent="Accesso in corso…";
    try{
      const session=await invoiceAuthRequest("/token?grant_type=password",{
        email:$("invoiceEmail").value.trim(),
        password:$("invoicePassword").value
      });
      session.expires_at=Math.floor(Date.now()/1000)+Number(session.expires_in||3600);
      writeInvoiceSession(session);
      $("invoicePassword").value="";
      status.textContent="Accesso riuscito.";
    }catch(error){status.textContent="Accesso non riuscito: "+error.message;}
    finally{button.disabled=false;renderInvoiceAuth();}
  });
  $("invoiceLogout")?.addEventListener("click",()=>{clearInvoiceSession();});
  $("invoiceSaveButton")?.addEventListener("click",saveInvoice);
  renderInvoiceAuth();
}
async function saveInvoice(){
  const button=$("invoiceSaveButton"), output=$("invoiceSaveResult");
  if(!invoicePreviewPayload){output.textContent="Prima calcola l’anteprima.";return;}
  button.disabled=true; output.textContent="Salvataggio in corso…";
  try{
    const accessToken=await getInvoiceAccessToken();
    const response=await fetch(NUFri_SAVE_URL,{
      method:"POST",
      headers:{
        "Content-Type":"application/json",
        "apikey":SUPABASE_PUBLISHABLE_KEY,
        "Authorization":"Bearer "+accessToken
      },
      body:JSON.stringify(invoicePreviewPayload),
      cache:"no-store"
    });
    const result=await response.json().catch(()=>({}));
    if(!response.ok||!result.ok) throw new Error(result.error||"HTTP "+response.status);
    output.textContent="Fattura salvata per "+formatMonth(result.mese.slice(0,7))+". Risparmio FV definitivo: "+formatEuro(result.risparmio_fv)+".";
    await loadData();
  }catch(error){
    output.textContent="Salvataggio non riuscito: "+error.message;
  }finally{renderInvoiceAuth();}
}

function previewInvoice(){
  const form=$("invoicePreviewForm");
  const output=$("invoicePreviewResult");
  if(!form||!output)return;
  form.addEventListener("input",()=>{invoicePreviewPayload=null;renderInvoiceAuth();output.textContent="Ricalcola l’anteprima.";});
  form.addEventListener("submit",event=>{
    event.preventDefault();
    invoicePreviewPayload=null;renderInvoiceAuth();
    const month=$("invoiceMonth").value;
    const withoutValue=$("invoiceWithoutPv").value;
    const withValue=$("invoiceWithPv").value;
    const without=Number(withoutValue);
    const withPv=Number(withValue);
    const creditValue=$("invoiceCreditRv").value;
    const credit=Number(creditValue);
    if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)||withoutValue.trim()===""||withValue.trim()===""||creditValue.trim()===""||!Number.isFinite(credit)||credit<0||credit>100000||Math.abs(Math.round(credit*100)-credit*100)>1e-7||
       !Number.isFinite(without)||!Number.isFinite(withPv)||without<0||withPv<0||without>100000||withPv>100000||
       Math.abs(Math.round(without*100)-without*100)>1e-7||Math.abs(Math.round(withPv*100)-withPv*100)>1e-7){
      output.innerHTML='<div class="invoice-error">Controlla il mese e inserisci tre importi non negativi, con massimo due decimali.</div>';
      return;
    }
    const savings=Math.round((without-withPv+credit)*100)/100;
    invoicePreviewPayload={month,costWithoutPv:Math.round(without*100)/100,costWithPv:Math.round(withPv*100)/100,creditRv:Math.round(credit*100)/100};
    const monthDate=month+"-01";
    const displayMonth=new Date(monthDate+"T12:00:00").toLocaleDateString("it-IT",{month:"long",year:"numeric"});
    output.innerHTML='<div class="invoice-result-heading">Controlla i dati</div>'+
      '<div class="settings-row"><span>Mese</span><strong>'+displayMonth+'</strong></div>'+
      '<div class="settings-row"><span>Costo senza FV</span><strong>'+formatEuro(without)+'</strong></div>'+
      '<div class="settings-row"><span>Costo con FV</span><strong>'+formatEuro(withPv)+'</strong></div>'+
      '<div class="settings-row"><span>Credito RV maturato</span><strong>'+formatEuro(credit)+'</strong></div>'+
      '<div class="invoice-savings-row"><span>Risparmio FV calcolato</span><strong>'+formatEuro(savings)+'</strong></div>'+
      '<div class="invoice-safety-note">Anteprima calcolata. Per registrarla e rendere definitivo il mese, usa Salva fattura.</div>';
    const saveButton=$("invoiceSaveButton"); if(saveButton)saveButton.disabled=!readInvoiceSession();
  });
}

function setupNavigation(){
  document.querySelectorAll(".nav-item").forEach(button=>{
    button.addEventListener("click",event=>{
      event.preventDefault();
      const page=button.getAttribute("data-page");
      if(page==="Oggi"||page==="Storico"||page==="Risparmio"||page==="Impostazioni"||page==="Fattura") setPage(page);
    });
  });

  document.querySelectorAll(".period-button").forEach(button=>{
    button.addEventListener("click",()=>renderHistory(button.dataset.period));
  });
}

setTodayDate();
setupNavigation();
previewInvoice();
setupInvoiceAuth();
$("settingsSync")?.addEventListener("click",()=>loadData());
$("settingsReset")?.addEventListener("click",()=>{if(confirm("Ripristinare i parametri iniziali dello storico?")){economicParameters=cloneEconomicParameters();saveEconomicParameters();renderSettings();renderSavingsPage();}});

// Calcolo condiviso tra la pagina Oggi e lo storico delle giornate concluse.
// Restituisce gli importi in centesimi, con la stessa regola di arrotondamento.
function getDailyBalanceCents(d,day){
  const raw=[d.produzione_fv_kwh,d.immesso_rete_kwh,d.prelevato_rete_kwh];
  const valid=raw.every(v=>v!=null&&String(v).trim()!==""&&Number.isFinite(Number(v))&&Number(v)>=0);
  const ids=["energia_acquistata","energia_immessa","potenza_p1","potenza_p3","bono_social","alquiler_contador","imposta_elettrica","iva"];
  const params=ids.map(id=>getParameterEntry(id,day));
  if(!valid||!params.every(p=>p&&p.value!=null&&Number.isFinite(Number(p.value))&&Number(p.value)>=0))return null;
  const [prod,exp,imp]=raw.map(Number);
  const [buy,sell,p1,p3,bono,rent,tax,vat]=params.map(p=>Number(p.value));
  const auto=Math.max(0,prod-exp)*buy;
  const exported=exp*sell, imported=imp*buy;
  const power=5.75*(p1+p3);
  const fixed=power+bono+rent;
  const energyNet=Math.max(0,imported-exported);
  const electricityTax=params[6].unit==="€/kWh"?imp*tax:Math.max(0,power+bono+energyNet)*tax/100;
  const taxes=electricityTax+(power+bono+energyNet+rent+electricityTax)*vat/100;
  const cents=v=>Math.round(v*100);
  const values=[cents(auto),cents(exported),-cents(imported),-cents(fixed),-cents(taxes)];
  values.push(values.reduce((sum,v)=>sum+v,0));
  return values;
}

async function loadData(){
  const status=$("status");
  status.textContent="Aggiornamento…";

  try{
    const headers={};

    if(SUPABASE_PUBLISHABLE_KEY&&!SUPABASE_PUBLISHABLE_KEY.startsWith("INSERIRE_")){
      headers.apikey=SUPABASE_PUBLISHABLE_KEY;
      headers.Authorization="Bearer "+SUPABASE_PUBLISHABLE_KEY;
    }

    const response=await fetch(SUPABASE_FUNCTION_URL,{method:"GET",headers,cache:"no-store"});
    const result=await response.json();

    if(!response.ok||!result.ok||!result.dati) throw new Error(result.error||"HTTP "+response.status);

    const d=result.dati;

    $("produzioneKwh").textContent=formatKwh(d.produzione_fv_kwh).replace(" kWh","");
    $("energiaProduzioneKw").textContent=formatKw(d.produzione_fv_kw);
    $("consumoKwh").textContent=formatKwh(d.consumo_casa_kwh);
    $("immessoKwh").textContent=formatKwh(d.immesso_rete_kwh);
    $("prelevatoKwh").textContent=formatKwh(d.prelevato_rete_kwh);

    // Bilancio energetico economico giornaliero (stima).
    const balanceIds=["oggiAutoEuro","oggiExportEuro","oggiImportEuro","oggiFixedEuro","oggiTaxEuro","oggiSaldoEuro"];
    const balanceNodes=balanceIds.map(id=>$(id));
    if(balanceNodes.every(Boolean)){
      const day=new Date().toLocaleDateString("sv-SE",{timeZone:"Europe/Madrid"});
      const values=getDailyBalanceCents(d,day);
      balanceNodes.forEach((node,i)=>{
        const v=values?.[i];
        node.textContent=v==null?"—":(v>0?"+":v<0?"−":"")+formatEuro(Math.abs(v)/100);
        node.style.color=v>0?"#15803d":v<0?"#dc2626":"";
      });
    }

    andamentoOggi=Array.isArray(result.andamento_oggi)?result.andamento_oggi:[];
    renderTodayChart(andamentoOggi);

    const produzioneOggi=Number(d.produzione_fv_kwh)||0;
    const immessoOggi=Number(d.immesso_rete_kwh)||0;
    $("pageRisparmioOggi").textContent=formatEuro(calcolaRisparmioOggi(produzioneOggi,immessoOggi));
    lastUpdateText=formatTime(d.rilevazione_at);

    storicoData=
      Array.isArray(result.mensile) ? result.mensile :
      Array.isArray(result.storico) ? result.storico :
      Array.isArray(result.storico_mensile) ? result.storico_mensile :
      [];

    risparmioData=
      Array.isArray(result.risparmio_mensile) ? result.risparmio_mensile :
      Array.isArray(result.risparmio) ? result.risparmio :
      Array.isArray(result.risparmioData) ? result.risparmioData :
      [];

    renderHistory(storicoPeriodo);
    renderSavingsPage();
    status.textContent="Dati aggiornati alle "+lastUpdateText;
    const syncStatus=$("settingsSyncStatus");
    if(syncStatus){syncStatus.textContent="Sincronizzazione riuscita";syncStatus.className="sync-state sync-ok";}
  }catch(error){
    console.error(error);
    status.textContent="Impossibile aggiornare i dati";
    const syncStatus=$("settingsSyncStatus");
    if(syncStatus){syncStatus.textContent="Sincronizzazione non riuscita";syncStatus.className="sync-state sync-error";}
  }
}

loadData();
setInterval(loadData,300000);

if("serviceWorker" in navigator){
  navigator.serviceWorker.register("./sw.js").catch(error=>console.error("Service Worker:",error));
}