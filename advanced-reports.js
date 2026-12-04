(function () {
  'use strict';
  var latest = null;
  function pad(n){return String(n).padStart(2,'0');}
  function localKey(d){return d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());}
  function today(){return localKey(new Date());}
  function monthKey(d){return d.getFullYear()+'-'+pad(d.getMonth()+1);}
  function addDays(key,days){var d=new Date(key+'T12:00:00');d.setDate(d.getDate()+days);return d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());}
  function rangeFor(mode){
    var now=new Date(),start='',end='';
    if(mode==='year'){var y=Number(document.getElementById('report-year').value)||now.getFullYear();start=y+'-01-01';end=y+'-12-31';}
    else if(mode==='custom'){start=document.getElementById('report-start').value;end=document.getElementById('report-end').value;}
    else {var m=document.getElementById('report-month').value||monthKey(now),p=m.split('-'),d=new Date(Number(p[0]),Number(p[1]),0);start=m+'-01';end=m+'-'+pad(d.getDate());}
    if(start&&end&&start>end){var t=start;start=end;end=t;}
    return {start:start,end:end};
  }
  function previousRange(r,mode){
    if(!r.start||!r.end)return {start:'',end:''};
    if(mode==='month'){var d=new Date(r.start+'T12:00:00');d.setMonth(d.getMonth()-1);var y=d.getFullYear(),m=d.getMonth()+1,last=new Date(y,m,0).getDate();return {start:y+'-'+pad(m)+'-01',end:y+'-'+pad(m)+'-'+pad(last)};}
    if(mode==='year'){var y=Number(r.start.slice(0,4))-1;return {start:y+'-01-01',end:y+'-12-31'};}
    var days=Math.round((new Date(r.end+'T12:00:00')-new Date(r.start+'T12:00:00'))/86400000)+1;
    var end=addDays(r.start,-1);return {start:addDays(end,-days+1),end:end};
  }
  function sum(a,fn){return a.reduce(function(s,x){return s+(Number(fn(x))||0);},0);}
  function money(v){var s=window.YakitSettings;return s&&s.money?s.money(v):new Intl.NumberFormat('tr-TR',{style:'currency',currency:(s&&s.get?s.get().currency:'TRY')}).format(v);}
  function setMode(mode){
    var m=document.getElementById('report-period-mode');if(m)m.value=mode;
    document.getElementById('report-month-wrap').classList.toggle('hidden',mode!=='month');
    document.getElementById('report-year-wrap').classList.toggle('hidden',mode!=='year');
    document.getElementById('report-custom-wrap').classList.toggle('hidden',mode!=='custom');
    render();
  }
  function render(input){
    if(input)latest=input;if(!latest)return;
    var mode=document.getElementById('report-period-mode');if(!mode)return;
    if(!document.getElementById('report-month').value)document.getElementById('report-month').value=monthKey(new Date());
    if(!document.getElementById('report-year').value)document.getElementById('report-year').value=new Date().getFullYear();
    if(!document.getElementById('report-start').value)document.getElementById('report-start').value=localKey(new Date(new Date().getFullYear(),new Date().getMonth(),1));
    if(!document.getElementById('report-end').value)document.getElementById('report-end').value=today();
    var r=rangeFor(mode.value);
    if(!r.start||!r.end){document.getElementById('report-period-label').textContent='Lütfen başlangıç ve bitiş tarihlerini seçin.';document.getElementById('report-period-summary').innerHTML='';document.getElementById('report-period-comparison').textContent='Karşılaştırma için geçerli bir tarih aralığı seçin.';return;}
    var prev=previousRange(r,mode.value);
    function pick(a,rg){return a.filter(function(x){var d=String(x.date||'');return d>=rg.start&&d<=rg.end;});}
    var fuel=pick(latest.refuels||[],r),other=pick(latest.expenses||[],r),pf=pick(latest.refuels||[],prev),po=pick(latest.expenses||[],prev);
    var fuelTotal=sum(fuel,function(x){return x.totalCost;}),otherTotal=sum(other,function(x){return x.amount;}),total=fuelTotal+otherTotal;
    var prevTotal=sum(pf,function(x){return x.totalCost;})+sum(po,function(x){return x.amount;});
    var liters=sum(fuel,function(x){return x.liters;}),diff=total-prevTotal,pct=prevTotal>0?diff/prevTotal*100:null;
    document.getElementById('report-period-label').textContent=r.start+' – '+r.end+' · '+((latest.vehicle&&latest.vehicle.name)||'Seçili araç');
    function tile(title,value,sub){return '<div class="rounded-xl border border-slate-100 bg-white p-3"><div class="text-[10px] font-semibold text-slate-400">'+title+'</div><div class="mt-1 text-base font-bold text-slate-800">'+value+'</div><div class="mt-0.5 text-[10px] text-slate-500">'+sub+'</div></div>';}
    var volume=liters.toFixed(2).replace('.',',')+' L';
    document.getElementById('report-period-summary').innerHTML=tile('Yakıt gideri',money(fuelTotal),fuel.length+' dolum · '+volume)+tile('Diğer giderler',money(otherTotal),other.length+' kayıt')+tile('Toplam harcama',money(total),'Seçili dönem')+tile('Önceki dönem',money(prevTotal),prev.start+' – '+prev.end);
    var trend=prevTotal>0?(diff>0?'artış':diff<0?'azalış':'değişim yok'):(total>0?'önceki dönemde kayıt yok':'harcama yok');
    document.getElementById('report-period-comparison').innerHTML='<div class="font-semibold text-slate-700">Önceki eşdeğer dönem karşılaştırması</div><div class="flex items-center justify-between gap-2"><span>Harcama farkı</span><strong>'+money(Math.abs(diff))+' '+(diff>0?'artış':diff<0?'azalış':'')+'</strong></div><div class="flex items-center justify-between gap-2"><span>Değişim</span><strong>'+(pct===null?trend:((pct>0?'+':'')+pct.toFixed(1).replace('.',',')+'% · '+trend))+'</strong></div><div class="text-[10px] text-slate-400">Karşılaştırma aralığı: '+prev.start+' – '+prev.end+'</div>';
    latest.filtered={refuels:fuel,expenses:other,range:r,previous:prev,totals:{fuel:fuelTotal,other:otherTotal,total:total,previous:prevTotal}};
  }
  function getFiltered(){return latest&&latest.filtered?latest.filtered:null;}
  window.YakitAdvancedReports={render:render,refresh:function(){render();},changeMode:setMode,getFiltered:getFiltered};
  document.addEventListener('DOMContentLoaded',function(){var mode=document.getElementById('report-period-mode');if(mode)setMode(mode.value||'month');});
})();