export async function compactImage(blob,maxEdge=1280,quality=.82){
  if(blob.type==='image/gif')return blob; // Preserve animated GIFs.
  const url=URL.createObjectURL(blob),image=new Image();
  try{
    await new Promise((resolve,reject)=>{image.onload=resolve;image.onerror=()=>reject(new Error('画像を読み込めませんでした'));image.src=url;});
    const scale=Math.min(1,maxEdge/Math.max(image.naturalWidth,image.naturalHeight));
    const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(image.naturalWidth*scale));canvas.height=Math.max(1,Math.round(image.naturalHeight*scale));
    const context=canvas.getContext('2d');context.imageSmoothingQuality='high';context.drawImage(image,0,0,canvas.width,canvas.height);
    const output=await new Promise(resolve=>canvas.toBlob(resolve,'image/webp',quality));
    return output&&output.size<blob.size?output:blob;
  }finally{URL.revokeObjectURL(url);}
}
export async function uploadCompact(client,blob,{thumbnail=false}={}){
  const main=await compactImage(blob),small=thumbnail?await compactImage(blob,480,.74):null,keys=[];
  async function put(file){const ext=({'image/webp':'webp','image/jpeg':'jpg','image/png':'png','image/gif':'gif'})[file.type];if(!ext)throw new Error('対応していない画像です');const key=crypto.randomUUID()+'.'+ext;const {error}=await client.storage.from('oitan-images').upload(key,file,{contentType:file.type,upsert:false,cacheControl:'31536000'});if(error)throw error;keys.push(key);return client.storage.from('oitan-images').getPublicUrl(key).data.publicUrl;}
  try{const url=await put(main),thumb=small&&small.size<main.size?await put(small):url;return {url,thumbnail:thumbnail?thumb:'',keys,before:blob.size,after:main.size,thumbBytes:small?Math.min(small.size,main.size):0};}
  catch(error){if(keys.length)await client.storage.from('oitan-images').remove(keys);throw error;}
}
export function addImageOptimizer(client){
  const button=document.createElement('button');button.type='button';button.className='stats-open';button.textContent='画像を軽くする';document.querySelector('.top-actions').append(button);
  const dialog=document.createElement('dialog');dialog.className='stats-dialog';dialog.innerHTML='<div class="stats-head"><h2>画像を軽くする</h2><button type="button" aria-label="画像の軽量化を閉じる">×</button></div><p>登録済みの画像を軽くして 一覧用の小さい画像も作ります</p><p>詳細画像は長辺1280pxまで 一覧用は480pxまで<br>元の画像は残します GIFは動きを保つため対象外です</p><button type="button" class="stats-open" id="optimize-start">登録済みの画像を軽量化する</button><p class="optimize-result" role="status" aria-live="polite"></p>';
  document.body.append(dialog);button.onclick=()=>dialog.showModal();const close=dialog.querySelector('.stats-head button'),start=dialog.querySelector('#optimize-start'),status=dialog.querySelector('.optimize-result');close.onclick=()=>dialog.close();let busy=false;dialog.addEventListener('cancel',e=>{if(busy)e.preventDefault();});
  start.onclick=async()=>{
    busy=true;start.disabled=true;close.disabled=true;let before=0,after=0,thumbs=0,done=0,failures=[];
    try{
      const admin=await client.rpc('oitan_is_admin');if(admin.error||admin.data!==true)throw new Error('管理者ログインが必要です');
      const result=await client.from('oitan_materials').select('id,record,version').is('deleted_at',null);if(result.error)throw result.error;
      const rows=result.data.filter(row=>row.record.image||row.record.sections?.some(s=>s.image));
      for(let i=0;i<rows.length;i++){
        const row=rows[i],record=structuredClone(row.record),uploaded=[];let changed=false,localBefore=0,localAfter=0,localThumbs=0;
        status.textContent=(i+1)+' / '+rows.length+'件 処理中';
        async function convert(url,thumbnail){
          if(!window.OitanBackend.validImage(url))return null;
          const response=await fetch(url);if(!response.ok)throw new Error('元画像の取得に失敗しました');const blob=await response.blob();if(blob.type==='image/gif')return null;
          const output=await uploadCompact(client,blob,{thumbnail});uploaded.push(...output.keys);localBefore+=output.before;localAfter+=output.after;localThumbs+=output.thumbBytes;return output;
        }
        try{
          if(record.image&&record.imageOptimization!==1){const output=await convert(record.image,true);if(output){record.image=output.url;record.thumbnail=output.thumbnail;record.imageOptimization=1;changed=true;}}
          for(const section of record.sections||[]){if(section.image&&section.imageOptimization!==1){const output=await convert(section.image,false);if(output){section.image=output.url;section.imageOptimization=1;changed=true;}}}
          if(changed){const saved=await client.from('oitan_materials').update({record}).eq('id',row.id).eq('version',row.version).is('deleted_at',null).select('id');if(saved.error)throw saved.error;if(!saved.data.length)throw new Error('別の画面で更新されたためスキップしました');before+=localBefore;after+=localAfter;thumbs+=localThumbs;done++;}
        }catch(error){if(uploaded.length)await client.storage.from('oitan-images').remove(uploaded);failures.push(record.title+'：'+error.message);}
      }
      const mb=n=>(n/1048576).toFixed(2)+'MB';status.textContent=done+'件 完了 詳細画像 '+mb(before)+' → '+mb(after)+' ／ 一覧用 '+mb(thumbs)+' 再読み込みすると反映されます'+(failures.length?' ／ 未完了 '+failures.join(' / '):'');
    }catch(error){status.textContent=error.message;}
    finally{busy=false;start.disabled=false;close.disabled=false;}
  };
}
