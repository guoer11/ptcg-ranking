(() => {
  'use strict';
  const byId=id=>document.getElementById(id);
  const role=()=>typeof pairingAccessRole!=='undefined'&&/\/(pairing|history)\.html$/.test(location.pathname)?pairingAccessRole:(typeof identityAccessRole!=='undefined'?identityAccessRole:'none');
  const client=()=>typeof identityClient!=='undefined'?identityClient:null;
  const session=()=>typeof identitySession!=='undefined'?identitySession:null;
  window.accountIsAdmin=()=>role()==='admin' && !!session() && typeof identityAuthorized!=='undefined' && identityAuthorized;
  let generation=0,busy=false;
  const validEmail=value=>/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)&&value.length<=254;
  const el=(tag,text,cls)=>{const node=document.createElement(tag);if(text)node.textContent=text;if(cls)node.className=cls;return node;};
  const groups=[['','未設定（原預設）'],['Junior','孩童組'],['Senior','少年組'],['Master','大師組']];
  function defaultFields(parent,player='',group=''){
    const playerLabel=el('label','PTCG ID（追蹤玩家）'),playerInput=el('input','','search-input');
    playerInput.type='text';playerInput.maxLength=18;playerInput.autocomplete='off';playerInput.placeholder='tw 開頭的 PTCG ID';playerInput.value=player||'';playerLabel.append(playerInput);
    const groupLabel=el('label','預設排行榜組別'),groupInput=el('select','','search-input');
    for(const [value,label] of groups){const option=el('option',label);option.value=value;groupInput.append(option);}
    groupInput.value=group||'';groupLabel.append(groupInput);
    for(const label of [playerLabel,groupLabel]){parent.append(label);}

    return ()=>{const id=playerInput.value.trim().toLowerCase();if(id&&!/^tw\d{1,16}$/.test(id))throw Error('請輸入有效的 PTCG ID（tw 加數字）。');return {default_player_id:id||null,default_group:groupInput.value||null};};
  }
  function setMessage(text,error=false){const node=byId('pairingGuestMessage');if(node){node.textContent=text;node.className='pairing-scout-message'+(error?' error':'');}}
  function applyRole(){
    const guest=role()==='guest';
    document.querySelectorAll('[data-app-target="deck"]').forEach(node=>{node.hidden=!['admin','guest'].includes(role());delete node.dataset.guestHidden;});
    document.querySelectorAll('.push-preferences').forEach(node=>{if(node.dataset.guestHidden==='1'){delete node.dataset.guestHidden;node.hidden=false;}});
    document.querySelectorAll('.push-preferences .push-pref-row:not(.push-pref-pairing)').forEach(node=>{node.hidden=guest;});
    document.querySelectorAll('.pairing-history-moved').forEach(node=>node.hidden=!['admin','guest'].includes(role()));
    document.querySelectorAll('.site-nav a[href="history.html"]').forEach(link=>{link.hidden=!['admin','guest'].includes(role());});
    const copy=document.querySelector('.status-card small:last-child');
    if(copy&&location.pathname.endsWith('pairing.html'))copy.textContent=role()==='admin'?'LINE + 網站推播':'網站推播 + 家庭裝置';
    const admin=window.accountIsAdmin();
    document.querySelectorAll('[data-app-target="line"],[data-app-target="grants"]').forEach(node=>{
      node.hidden=!admin;
      if(admin)node.style.removeProperty('display');
      else node.style.setProperty('display','none','important');
    });
    if(!admin && document.querySelector('[data-account-view="line"]:not([hidden]),[data-account-view="grants"]:not([hidden])')){
      window.showAccountHubView?.('home');
    }
    const section=byId('pairingGuestAdmin');
    if(section){section.hidden=!admin;if(section.hidden){generation++;byId('pairingGuestList')?.replaceChildren();}}
  }
  function ensure(){
    const host=document.querySelector('[data-account-view="grants"]');
    if(!host)return;
    if(!byId('pairingGuestAdmin')){
      const section=el('section','','push-status-box');section.id='pairingGuestAdmin';section.hidden=true;
      section.innerHTML='<div class="grant-create"><strong>授權管理</strong><small>授權即時配對、共用牌組清單新增與賽事歷史唯讀查詢，私人備註與 LINE 不開放。停用不會刪除已貢獻的牌組。</small><label>使用者名稱<input id="pairingGuestName" class="search-input" maxlength="80" placeholder="方便辨識"></label><label>Google 帳號<input id="pairingGuestEmail" class="search-input" type="email" maxlength="254" autocomplete="off" placeholder="example@gmail.com"></label><div class="push-actions"><button id="pairingGuestAdd" class="primary-btn" type="button">新增授權</button><button id="pairingGuestRefresh" class="secondary-btn" type="button">重新讀取</button></div></div><p id="pairingGuestMessage" role="status" aria-live="polite"></p><div id="pairingGuestList"></div>';
      const initial=el('div');section.querySelector(".grant-create").insertBefore(initial,section.querySelector('.push-actions'));const readDefaults=defaultFields(initial);
      host.append(section);
      byId('pairingGuestAdd').onclick=async()=>{
        if(busy||role()!=='admin'||!session())return;
        const name=byId('pairingGuestName').value.trim(),email=byId('pairingGuestEmail').value.trim().toLowerCase();
        if(!name||!validEmail(email))return setMessage('請輸入使用者名稱及有效的 Google 電子郵件。',true);
        busy=true;
        try{
          const {error}=await client().from('pairing_guest_grants').insert({email,display_name:name,active:true,...readDefaults()});
          if(error)throw error;
          byId('pairingGuestName').value='';byId('pairingGuestEmail').value='';initial.querySelectorAll('input,select').forEach(input=>input.value='');await refresh();
          setMessage('授權已新增，使用者可用該 Google 帳號登入。');
        }catch(error){setMessage(error?.code==='23505'?'此帳號已在清單中，可直接恢復授權。':error?.message||'新增失敗',true);}
        finally{busy=false;}
      };
      byId('pairingGuestRefresh').onclick=refresh;
    }
    applyRole();
  }
  async function refresh(){
    ensure();
    if(role()!=='admin'||!client()||!session()||!byId('pairingGuestList'))return;
    const version=++generation,uid=session().user.id;
    try{
      const {data,error}=await client().from('pairing_guest_grants').select('email,display_name,active,created_at,default_player_id,default_group').order('created_at');
      if(error)throw error;
      if(version!==generation||role()!=='admin'||session()?.user.id!==uid)return;
      const list=byId('pairingGuestList');list.replaceChildren();
      if(!data?.length){list.append(el('small','尚未授權任何使用者；原有功能不受影響。'));return;}
      for(const row of data){
        const card=el('article','','grant-card');
        card.dataset.active=String(row.active);
        const fields=el('div','','grant-fields'),actions=el('div','','grant-actions');
        const text=el('div','','grant-identity');text.append(el('strong',row.display_name),el('small',row.email),el('small',row.active?'已啟用':'已停用','grant-status'));
        const button=el('button',row.active?'停用授權':'恢復授權','secondary-btn');button.type='button';
        button.onclick=async()=>{
          if(role()!=='admin'||busy)return;
          if(row.active&&!confirm('停用後將停止此使用者的配對追蹤及家庭通知，已登記牌組會保留。確定停用？'))return;
          busy=true;button.disabled=true;
          try{
            const {error}=await client().from('pairing_guest_grants').update({active:!row.active}).eq('email',row.email);
            if(error)throw error;
            await refresh();setMessage(row.active?'已停用授權。':'已恢復授權；請使用者重新開始追蹤及確認裝置設定。');
          }catch(error){setMessage(error?.message||'更新失敗',true);}
          finally{busy=false;button.disabled=false;}
        };
        const readDefaults=defaultFields(fields,row.default_player_id,row.default_group);
        const save=el('button','儲存預設設定','secondary-btn');save.type='button';
        save.onclick=async()=>{if(role()!=='admin'||busy||!session())return;busy=true;save.disabled=true;try{
          const {error}=await client().from('pairing_guest_grants').update(readDefaults()).eq('email',row.email);if(error)throw error;
          await refresh();setMessage('預設玩家及排行榜組別已儲存；使用者重新開啟頁面後生效。');
        }catch(error){setMessage(error?.message||'儲存失敗',true);}finally{busy=false;save.disabled=false;}};
        actions.append(save,button);card.append(text,fields,actions);list.append(card);
      }
    }catch(error){if(version===generation)setMessage(error?.message||'授權清單讀取失敗',true);}
  }
  document.addEventListener('account-hub-ready',()=>{ensure();if(role()==='admin')void refresh();});
  document.addEventListener('pairing:role-changed',()=>{ensure();applyRole();if(role()==='admin')void refresh();});
  document.addEventListener('pairing:auth-ready',applyRole);
  document.addEventListener('DOMContentLoaded',()=>{ensure();applyRole();});
  document.addEventListener('click',event=>{if(event.target.closest?.('[data-app-target="grants"]')&&role()==='admin')void refresh();});
})();
