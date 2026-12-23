/* Independent match archive registration; never create a player watch. */
(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.PTCGManualArchive=api;
})(typeof globalThis==='object'?globalThis:this,function(){
  'use strict';
  function source(raw){
    let u;
    try{u=new URL(String(raw||'').trim());}catch{throw Error('請貼上完整的 TCG Meister 官方賽事網址。');}
    const tids=u.searchParams.getAll('tid'),tid=tids[0]||'';
    if(u.protocol!=='https:'||u.hostname!=='tcg.sfc-jpn.jp'||u.port||u.username||u.password||!/^\/tour(?:round)?\.asp$/i.test(u.pathname)||tids.length!==1||!/^\d{1,12}$/.test(tid)||tid==='3000442')
      throw Error('只接受有效的 TCG Meister 活動或 Round 配對網址。');
    return {tid,url:'https://tcg.sfc-jpn.jp/tour.asp?tid='+tid};
  }
  function status(event){
    if(event?.status==='completed')return '已完成封存';
    if(event?.status==='expired')return '已停止回查（逾期）';
    if(event?.last_error)return '封存中・部分查詢異常';
    if(event?.final_seen_at)return '已取得最終排名・確認中';
    if(event?.last_round)return '封存中・已取得 Round '+event.last_round;
    return '封存中・尚未取得官方資料';
  }
  function visibleRows(events){
    const rows=Array.isArray(events)?events:[];
    return [...rows.filter(x=>x.status==='collecting'),...rows.filter(x=>x.status!=='collecting').slice(0,5)];
  }
  function mount({doc,request,reload,currentUser,isAdmin,getArchives,inspect,hasUnsaved=()=>false}){
    const form=doc.getElementById('matchArchiveRegisterForm');
    if(!form)return null;
    const input=doc.getElementById('matchArchiveRegisterUrl'),button=doc.getElementById('matchArchiveRegisterButton'),feedback=doc.getElementById('matchArchiveRegisterStatus'),list=doc.getElementById('matchArchiveRegisterList');
    let busy=false,owner='';
    const allowed=()=>Boolean(currentUser()&&isAdmin());
    const same=uid=>Boolean(uid&&currentUser()===uid&&isAdmin());
    function message(value,error=false){feedback.textContent=value;feedback.dataset.error=error?'1':'0';}
    function controls(){button.disabled=busy||!allowed();form.setAttribute('aria-busy',String(busy));}
    function render(events=getArchives()){
      const uid=allowed()?currentUser():'';
      if(uid!==owner){owner=uid;input.value='';message('');}
      controls();list.replaceChildren();
      if(!uid)return;
      const rows=visibleRows(events);
      if(!rows.length){const empty=doc.createElement('li');empty.textContent='目前尚無封存賽事。';list.append(empty);return;}
      for(const row of rows){
        const tid=String(row.tid||'');if(!/^\d{1,12}$/.test(tid))continue;
        const li=doc.createElement('li'),open=doc.createElement('button'),meta=doc.createElement('span');
        open.type='button';open.className='archive-register-event';open.textContent=(row.title||'待取得賽事名稱')+'｜TID '+tid;
        open.addEventListener('click',async()=>{
          if(!same(uid))return;
          if(hasUnsaved()){message('請先儲存 TOP8 戰況再切換賽事。',true);return;}
          try{await inspect(tid);}catch(e){if(same(uid))message(String(e.message||e),true);}
        });
        meta.textContent=status(row);meta.className='archive-register-state';meta.dataset.state=row.status==='expired'||row.last_error?'attention':row.status==='completed'?'done':'active';
        li.append(open,meta);list.append(li);
      }
    }
    form.addEventListener('submit',async ev=>{
      ev.preventDefault();
      if(busy||!allowed())return;
      if(hasUnsaved()){message('請先儲存 TOP8 戰況，再新增封存。',true);return;}
      let parsed;
      try{parsed=source(input.value);}catch(e){message(e.message,true);return;}
      const uid=currentUser();busy=true;controls();message('正在登記整場賽事封存…');
      let registered=false;
      try{
        // The existing admin-only API is idempotent by TID. It does not
        // create a player watch, subscribe to notifications or run the crawler.
        const existing=(getArchives()||[]).find(x=>String(x.tid)===parsed.tid);
        if(!existing){const reply=await request('register',{url:parsed.url});if(!reply?.ok||String(reply.tid)!==parsed.tid)throw Error('登記回應不符合預期，請先更新封存清單確認。');}
        registered=true;
        if(!same(uid))return;
        input.value='';
        if(hasUnsaved()){message('已登記 TID '+parsed.tid+'；請先儲存 TOP8，再更新封存清單。');return;}
        const latest=await reload();if(!same(uid))return;
        const row=(Array.isArray(latest)?latest:[]).find(x=>String(x.tid)===parsed.tid);
        render(Array.isArray(latest)?latest:getArchives());
        if(row){message('TID '+parsed.tid+'｜'+status(row)+(row.status==='expired'?'；重複登記不會重新啟動。':'。可點選下方賽事查看。'),row.status==='expired');}
        else message('已登記 TID '+parsed.tid+'，但尚未確認清單狀態；請按更新封存清單。',true);
      }catch(e){if(same(uid))message(registered?'已登記，但清單更新失敗；請按更新封存清單。':'尚未確認登記成功：'+String(e.message||e),true);}
      finally{busy=false;controls();}
    });
    return {render};
  }
  return {source,status,visibleRows,mount};
});
