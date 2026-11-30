(function (root) {
  'use strict';
  function inspect(raw) {
    if (typeof raw !== 'string' || !raw.trim()) return { ok:false, reason:'Kayıt verisi boş veya okunamıyor.' };
    var data;
    try { data=JSON.parse(raw); } catch(e) { return {ok:false,reason:'Kayıt dosyası geçerli JSON değil: '+(e&&e.message?e.message:'ayrıştırma hatası')}; }
    if (!data || typeof data!=='object' || Array.isArray(data)) return {ok:false,reason:'Ana kayıt yapısı geçerli bir nesne değil.'};
    if (!Array.isArray(data.vehicles) || !data.vehicles.length) return {ok:false,reason:'Araç listesi eksik veya boş.'};
    var ids=Object.create(null);
    for(var i=0;i<data.vehicles.length;i++){
      var v=data.vehicles[i];
      if(!v||typeof v.id!=='string'||!v.id||typeof v.name!=='string'||!v.name.trim()) return {ok:false,reason:'Araç listesinde kimliği veya adı eksik kayıt var.'};
      if(ids[v.id]) return {ok:false,reason:'Araç listesinde yinelenen kimlik var: '+v.id};
      ids[v.id]=true;
    }
    var keys=['refuels','expenses','trips','reminders','recurring'];
    for(var c=0;c<keys.length;c++){
      var key=keys[c];
      if(data[key]!=null&&!Array.isArray(data[key])) return {ok:false,reason:key+' listesi geçerli bir liste değil.'};
      var rows=data[key]||[];
      for(var j=0;j<rows.length;j++) if(!rows[j]||typeof rows[j]!=='object'||Array.isArray(rows[j])||typeof rows[j].id!=='string'||!rows[j].id) return {ok:false,reason:key+' listesinde kimliği eksik veya bozuk kayıt var.'};
    }
    if(data.budgets!=null&&(!data.budgets||typeof data.budgets!=='object'||Array.isArray(data.budgets))) return {ok:false,reason:'Bütçe verilerinin yapısı geçersiz.'};
    if(data.activeVehicleId!=null&&typeof data.activeVehicleId!=='string') return {ok:false,reason:'Seçili araç kimliği geçersiz.'};
    if(data.activeVehicleId&&!ids[data.activeVehicleId]) return {ok:false,reason:'Seçili araç araç listesinde bulunamadı.'};
    return {ok:true,data:data,reason:''};
  }
  root.YakitDataSafety={inspect:inspect};
})(typeof window!=='undefined'?window:globalThis);
