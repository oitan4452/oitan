import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.86.0';
import {uploadCompact,addImageOptimizer} from './image-tools.js?v=20261201-images';


const config = window.OITAN_CONFIG || {};
let client;
function db() {
  if (!config.supabaseUrl || !config.publishableKey) throw new Error('保存先が未設定です。config.js と初期設定の手順を確認してください。');
  return client ||= createClient(config.supabaseUrl, config.publishableKey);
}
function checked(result) { if (result.error) throw new Error(result.error.message); return result.data; }
function decode(row) { return {...row.record,id:row.id,version:row.version}; }
async function owner() { return checked(await db().rpc('oitan_is_admin')) === true; }
function clean(input) {
  if (!['pose','palette','outfit','expression','reference'].includes(input.category)) throw new Error('カテゴリを選んでください。');
  const sections = input.sections || [];
  if (sections.length > 30) throw new Error('セクションは30個までです。');
  return {title:input.title,category:input.category,tags:input.tags||[],colors:input.colors||[],prompt:input.prompt||'',sections,notes:input.notes||'',source:input.source||'',created:input.created||Date.now(),updated:Date.now()};
}
async function imageFor(value,previous,thumbnail=false) {
  if (!value) return {url:'',keys:[]};
  if (value === previous && !value.startsWith('data:')) return {url:value,keys:[]};
  if (!/^data:image\/(png|jpeg|webp|gif);base64,/.test(value)) throw new Error('画像を選び直してください。');
  const blob = await (await fetch(value)).blob();
  if (blob.size > 8*1024*1024) throw new Error('画像は8MB以下にしてください。');
  return uploadCompact(db(),blob,{thumbnail});
}
window.OitanBackend = {
  validImage(value) {
    try { const url = new URL(value); return url.origin === new URL(config.supabaseUrl).origin && url.pathname.startsWith('/storage/v1/object/public/oitan-images/'); } catch { return false; }
  },
  async request(path,options={}) {
    const method=options.method||'GET';
    if (path==='/api/session') {
      if (!config.supabaseUrl || !config.publishableKey) return {isAdmin:false,signedIn:false};
      const session=checked(await db().auth.getSession()).session;
      const isAdmin=session?await owner():false;
      if(isAdmin&&!document.querySelector('#optimize-start'))addImageOptimizer(db());
      import('./analytics.js?v=20261201-count-check').then(({initAnalytics})=>initAnalytics(db(),isAdmin)).catch(()=>{});
      return {signedIn:!!session,isAdmin};
    }
    if (method==='GET') {
      if (!config.supabaseUrl || !config.publishableKey) return {items:[]};
      const response=await fetch(config.supabaseUrl+'/rest/v1/oitan_materials?select=id,record,version&deleted_at=is.null&order=created_at.asc',{headers:{apikey:config.publishableKey}});
      if(!response.ok)throw new Error('素材を読み込めませんでした。通信状態を確認して再読み込みしてください。');
      return {items:(await response.json()).map(decode)};
    }
    if (!await owner()) throw new Error('追加・編集・削除は管理者だけが利用できます。');
    const input=JSON.parse(options.body);
    const id=path.startsWith('/api/items/')?path.slice('/api/items/'.length):null;
    if (method==='DELETE') {
      const rows=checked(await db().from('oitan_materials').update({deleted_at:new Date().toISOString()}).eq('id',id).eq('version',input.version).is('deleted_at',null).select('id'));
      if (!rows.length) throw new Error('別の画面で更新されています。再読み込みしてください。');
      return {ok:true};
    }
    let previous;
    if (id) previous=checked(await db().from('oitan_materials').select('record,version').eq('id',id).is('deleted_at',null).single());
    if(previous && previous.version!==input.version) throw new Error('別の画面で更新されています。再読み込みしてください。');
    const record=clean(input);
    const uploaded=[];
    try {
      const image=await imageFor(input.category==='palette'?'':input.image,previous?.record.image,true);
      record.image=image.url;uploaded.push(...image.keys);
      if(image.url){record.thumbnail=image.thumbnail||(input.image===previous?.record.image?previous?.record.thumbnail:'')||'';record.imageOptimization=image.thumbnail?1:previous?.record.imageOptimization||0;}
      record.sections=await (async()=>{const result=[];for(const section of record.sections){
        const previousImage=(previous?.record.sections||[]).find(entry=>entry.image===section.image)?.image;
        const attachment=await imageFor(section.image,previousImage);
        uploaded.push(...attachment.keys);
        const oldSection=(previous?.record.sections||[]).find(entry=>entry.image===section.image);
        result.push({...section,image:attachment.url,imageOptimization:attachment.keys.length?1:oldSection?.imageOptimization||0});
      }return result;})();
      const result=id ? await db().from('oitan_materials').update({record}).eq('id',id).eq('version',input.version).is('deleted_at',null).select('id,record,version').single() : await db().from('oitan_materials').insert({record}).select('id,record,version').single();
      return {item:decode(checked(result))};
    } catch(error) {
      if(uploaded.length) await db().storage.from('oitan-images').remove(uploaded);
      throw error;
    }
  },
  async login(email,password) { checked(await db().auth.signInWithPassword({email,password})); if(!await owner()){await db().auth.signOut();throw new Error('このアカウントには編集権限がありません。');} },
  async logout() { checked(await db().auth.signOut()); }
};
await import('./vault.js?v=20261201-images');
