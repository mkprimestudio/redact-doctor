/* piclabs tools - Redact Doctor.
   Finds redaction that is only painted over, invisible text, text pushed off the page,
   hidden layers, metadata and personal data; then removes the text from the file itself
   and checks the result before handing it back. Everything runs on the device.

   The engine below is plain functions on window.RD so it can be exercised without a page. */
(()=>{
"use strict";
const W=(typeof window!=="undefined")?window:globalThis;
const RD=W.RD=W.RD||{};
const T=(en,ar)=>(W.PLT?W.PLT(en,ar):en);

/* ------------------------------------------------------------------ text helpers */
const latin1=u8=>{let s="";for(let i=0;i<u8.length;i+=8192)s+=String.fromCharCode.apply(null,u8.subarray(i,i+8192));return s};
const bytesOf=str=>{const u=new Uint8Array(str.length);for(let i=0;i<str.length;i++)u[i]=str.charCodeAt(i)&255;return u};
/* arabic-indic and persian digits become ascii so one pattern covers both, while the
   original character offsets are kept so a match can be mapped back to the page */
const DIGIT={};
"٠١٢٣٤٥٦٧٨٩".split("").forEach((d,i)=>DIGIT[d]=i);
"۰۱۲۳۴۵۶۷۸۹".split("").forEach((d,i)=>DIGIT[d]=i);
const asciiDigits=s=>s.replace(/[٠-٩۰-۹]/g,d=>DIGIT[d]);
const normDigits=s=>asciiDigits(s).replace(/[٠-٩۰-۹]/g,d=>String(DIGIT[d]));

/* ------------------------------------------------------------------ personal data */
const EG_GOV=new Set(["01","02","03","04","05","06","07","08","09","10","11","12","13","14","15","16","17","18","19","20","21","22","23","24","25","26","27","28","29","30","31","32","33","34","35","88"]);
function egNationalId(raw){
  const d=normDigits(raw).replace(/\D/g,"");
  if(d.length!==14)return false;
  const c=+d[0];if(c!==2&&c!==3)return false;
  const y=(c===2?1900:2000)+ +d.slice(1,3),m=+d.slice(3,5),day=+d.slice(5,7);
  if(m<1||m>12||day<1||day>31)return false;
  const dt=new Date(Date.UTC(y,m-1,day));
  if(dt.getUTCFullYear()!==y||dt.getUTCMonth()!==m-1||dt.getUTCDate()!==day)return false;
  if(!EG_GOV.has(d.slice(7,9)))return false;
  if(+d.slice(9,13)===0)return false;
  return true;
}
function luhn(d){let s=0,alt=false;for(let i=d.length-1;i>=0;i--){let n=+d[i];if(alt){n*=2;if(n>9)n-=9}s+=n;alt=!alt}return s%10===0}
function ibanOk(raw){
  const s=raw.replace(/[\s-]/g,"").toUpperCase();
  if(!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(s))return false;
  const m=s.slice(4)+s.slice(0,4);
  let rem=0;
  for(const ch of m){const v=/[0-9]/.test(ch)?ch:String(ch.charCodeAt(0)-55);for(const c of v)rem=(rem*10+ +c)%97}
  return rem===1;
}
/* the checks, one per kind of number. A run of digits is offered to each of them,
   because the same 14 digits are a national ID and never a card, and the other way round. */
const rev=s=>[...s].reverse().join("");
function phoneOk(d){
  if(d.length===11&&/^01[0125]\d{8}$/.test(d))return true;
  if((d.length===12||d.length===13)&&/^0020|^20/.test(d)){
    const t="0"+d.replace(/^(0020|20)/,"");
    return t.length===11&&/^01[0125]\d{8}$/.test(t);
  }
  return false;
}
const PII=[
 {id:"email",sev:"high",label:["Email address","بريد إلكتروني"],
  re:/[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.[\p{L}]{2,}/gu},
 {id:"iban",sev:"high",label:["IBAN","رقم IBAN"],
  re:/(?<![A-Z0-9])([A-Z]{2}\d{2}(?:[ ]?[A-Z0-9]){11,30})(?![A-Z0-9])/g,ok:m=>ibanOk(m[1])},
];
function findPii(text){
  const t=normDigits(text);
  const out=[],taken=[];
  const free=(a,b)=>!taken.some(([x,y])=>a<y&&b>x);
  const add=(a,b,type,sev,label)=>{
    if(!free(a,b))return;
    taken.push([a,b]);
    out.push({type,sev,label,text:text.slice(a,b),start:a,end:b});
  };
  for(const p of PII){
    p.re.lastIndex=0;let m;
    while((m=p.re.exec(t))){
      if(p.ok&&!p.ok(m))continue;
      add(m.index,m.index+m[0].length,p.id,p.sev,p.label);
    }
  }
  /* every run of digits, with the separators a person types */
  const run=/(?<![\d])([\d][\d\s.\-]{5,26}[\d])(?![\d])/g;
  let m;
  while((m=run.exec(t))){
    const raw=m[1],digits=raw.replace(/\D/g,"");
    const a=m.index,b=a+raw.length;
    if(digits.length===14&&(egNationalId(digits)||egNationalId(rev(digits)))){
      add(a,b,"eg-id","high",["Egyptian national ID","الرقم القومي المصري"]);continue;
    }
    if(digits.length>=10&&digits.length<=13&&(phoneOk(digits)||phoneOk(rev(digits)))){
      add(a,b,"eg-phone","high",["Egyptian mobile number","رقم موبايل مصري"]);continue;
    }
    if(digits.length>=13&&digits.length<=19&&/^[3-6]/.test(digits)&&luhn(digits)){
      add(a,b,"card","high",["Card number","رقم بطاقة"]);continue;
    }
  }
  return out.sort((x,y)=>x.start-y.start);
}
RD.findPii=findPii;RD.egNationalId=egNationalId;

/* ------------------------------------------------------------------ pdf.js helpers */
/* matrices are column-vector ones, the same as APPLY below: (A*B) means B is applied first */
const MUL=(a,b)=>[a[0]*b[0]+a[2]*b[1],a[1]*b[0]+a[3]*b[1],a[0]*b[2]+a[2]*b[3],a[1]*b[2]+a[3]*b[3],a[0]*b[4]+a[2]*b[5]+a[4],a[1]*b[4]+a[3]*b[5]+a[5]];
const APPLY=(m,x,y)=>[m[0]*x+m[2]*y+m[4],m[1]*x+m[3]*y+m[5]];
function inv(m){
  const det=m[0]*m[3]-m[1]*m[2];
  if(!det)return [1,0,0,1,0,0];
  const a=m[3]/det,b=-m[1]/det,c=-m[2]/det,d=m[0]/det;
  return [a,b,c,d,-(a*m[4]+c*m[5]),-(b*m[4]+d*m[5])];
}
const rectOf=pts=>{
  const xs=pts.map(p=>p[0]),ys=pts.map(p=>p[1]);
  return {x:Math.min(...xs),y:Math.min(...ys),w:Math.max(...xs)-Math.min(...xs),h:Math.max(...ys)-Math.min(...ys)};
};
const area=r=>Math.max(0,r.w)*Math.max(0,r.h);
function inter(a,b){
  const x=Math.max(a.x,b.x),y=Math.max(a.y,b.y);
  const x2=Math.min(a.x+a.w,b.x+b.w),y2=Math.min(a.y+a.h,b.y+b.h);
  return {x,y,w:Math.max(0,x2-x),h:Math.max(0,y2-y)};
}
const overlapFrac=(a,b)=>{const i=inter(a,b);return area(a)?area(i)/area(a):0};
/* pdf.js hands back each text run already in page space (origin bottom-left, y up),
   which is exactly the space the content stream and pdf-lib both work in */
function itemBox(item){
  const tr=item.transform,w=item.width||0,h=item.height||0;
  /* item.width and item.height are already in page units, so they are laid along the
     run's own directions rather than pushed through the matrix again */
  const len1=Math.hypot(tr[0],tr[1])||1,len2=Math.hypot(tr[2],tr[3])||1;
  const dx=tr[0]/len1,dy=tr[1]/len1,ux=tr[2]/len2,uy=tr[3]/len2,ox=tr[4],oy=tr[5];
  return rectOf([[ox,oy],[ox+w*dx,oy+w*dy],[ox+h*ux,oy+h*uy],[ox+w*dx+h*ux,oy+w*dy+h*uy]]);
}
function pageSpaceItems(textContent){
  return (textContent.items||[]).filter(it=>it.str&&it.str.trim()).map(it=>({
    str:it.str,box:itemBox(it),dir:it.dir,
    size:Math.hypot(it.transform[2],it.transform[3])||Math.hypot(it.transform[0],it.transform[1])||0,
  }));
}

/* ------------------------------------------------------------------ pixel probe */
/* the most reliable test for a painted-over line: if the pixels where the text sits are
   flat, the glyphs never reach the screen, whatever the file says the colour is */
function pixelStats(ctx,b,vt){
  const pts=[[b.x,b.y],[b.x+b.w,b.y],[b.x,b.y+b.h],[b.x+b.w,b.y+b.h]].map(([x,y])=>APPLY(vt,x,y));
  const xs=pts.map(p=>p[0]),ys=pts.map(p=>p[1]);
  let x=Math.max(0,Math.floor(Math.min(...xs))),y=Math.max(0,Math.floor(Math.min(...ys)));
  let w=Math.max(1,Math.min(ctx.canvas.width-x,Math.ceil(Math.max(...xs)-Math.min(...xs))));
  let h=Math.max(1,Math.min(ctx.canvas.height-y,Math.ceil(Math.max(...ys)-Math.min(...ys))));
  /* the middle band only: the top and bottom of a text box catch the page behind it */
  if(h>=6){const cut=Math.floor(h*0.22);y+=cut;h-=cut*2}
  if(w<1||h<1)return null;
  const d=ctx.getImageData(x,y,w,h).data;
  const bins=new Uint32Array(16);
  let sum=0,n=0;
  for(let i=0;i<d.length;i+=4){
    const l=0.299*d[i]+0.587*d[i+1]+0.114*d[i+2];
    sum+=l;n++;
    bins[Math.min(15,Math.floor(l/16))]++;
  }
  const mean=sum/n;
  let top=0;
  for(let i=0;i<16;i++)if(bins[i]>bins[top])top=i;
  /* the share of one tone: a line that never reaches the screen is all one colour,
     even when a row or two at the edge of the box catches the page behind it */
  const flat=bins[top]/n;
  return {mean,std:0,flat,tone:top*16+8};
}

/* the decoded page content stream(s), joined: what the file itself says to draw */
function pageContents(PDFLib,plDoc,pageIndex){
  const {PDFName,PDFArray,PDFRawStream,decodePDFRawStream}=PDFLib;
  const page=plDoc.getPage(pageIndex);
  const ctx=plDoc.context;
  const ref=page.node.get(PDFName.of("Contents"));
  const resolved=ctx.lookup(ref);
  let refs=[];
  if(resolved instanceof PDFArray)refs=resolved.asArray().slice();
  else if(ref)refs=[ref];
  let joined="";
  for(const r of refs){
    const st=ctx.lookup(r);
    if(!(st instanceof PDFRawStream))continue;
    let b;
    try{b=decodePDFRawStream(st).decode()}catch(e){return null}
    joined+=latin1(b)+"\n";
  }
  return refs.length?joined:null;
}

/* ------------------------------------------------------------------ analysis */
async function analyzePdf(opts){
  const {bytes,PDFLib,pdfjsLib,render,onProgress,docOptions}=opts;
  const doc=await pdfjsLib.getDocument(Object.assign({data:bytes.slice?bytes.slice(0):bytes,isEvalSupported:false},docOptions||{})).promise;
  let plDoc=null;
  if(PDFLib){try{plDoc=await PDFLib.PDFDocument.load(bytes,{ignoreEncryption:true,updateMetadata:false})}catch(e){plDoc=null}}
  const findings=[],pages=[];
  const push=f=>{f.id="f"+findings.length;findings.push(f);return f};

  /* file level: metadata, attachments, javascript */
  let meta={};
  try{
    const m=await doc.getMetadata();
    const info=(m&&m.info)||{};
    const xmp=(m&&m.metadata&&m.metadata.getAll)?m.metadata.getAll():null;
    const fields=[["Title",info.Title],["Author",info.Author],["Subject",info.Subject],["Keywords",info.Keywords],["Creator",info.Creator],["Producer",info.Producer],["Created",info.CreationDate],["Modified",info.ModDate]];
    for(const [k,v] of fields){
      if(!v)continue;
      push({kind:"metadata",page:0,severity:"medium",field:k,text:String(v).slice(0,200),
        label:["File metadata: "+k,"بيانات الملف: "+k]});
    }
    if(xmp){
      const x={};
      if(x.dcCreator||/dc:creator/.test(JSON.stringify(xmp)))x["dc:creator"]=true;
      const s=JSON.stringify(xmp);
      for(const k of ["dc:creator","dc:title","xmp:CreatorTool","pdf:Producer","xmpMM:DocumentID","photoshop:Credit"]){
        if(s.indexOf('"'+k+'"')>=0)push({kind:"metadata",page:0,severity:"low",field:k,text:"",label:["XMP metadata: "+k,"بيانات XMP: "+k]});
      }
    }
    if(info&&info.IsLinearized)void 0;
  }catch(e){}
  try{
    const at=await doc.getAttachments();
    for(const k of Object.keys(at||{})){
      push({kind:"attachment",page:0,severity:"high",field:at[k].filename||k,text:"",
        label:["Embedded file: "+(at[k].filename||k),"ملف مدمج: "+(at[k].filename||k)]});
    }
  }catch(e){}
  try{
    const js=doc.getJSActions?await doc.getJSActions():null;
    if(js&&Object.keys(js).length)push({kind:"script",page:0,severity:"high",text:Object.keys(js).join(", "),
      label:["The file runs JavaScript","الملف بيشغّل JavaScript"]});
  }catch(e){}

  /* optional content: layers that are switched off still hold their text */
  let hiddenLayers=[];
  try{
    const oc=await doc.getOptionalContentConfig();
    const groups=oc.getGroups?oc.getGroups():{};
    for(const id of Object.keys(groups||{})){
      const g=groups[id];
      const vis=oc.isVisible?oc.isVisible(id):(g&&g.visible!==false);
      if(vis===false)hiddenLayers.push({id,name:(g&&g.name)||id});
    }
    if(hiddenLayers.length)push({kind:"hidden-layer",page:0,severity:"medium",text:hiddenLayers.map(h=>h.name).join(", "),
      label:["Hidden layer: "+hiddenLayers.map(h=>h.name).join(", "),"طبقة مخفية: "+hiddenLayers.map(h=>h.name).join(", ")]});
  }catch(e){}

  for(let p=1;p<=doc.numPages;p++){
    if(onProgress)onProgress(p,doc.numPages);
    const page=await doc.getPage(p);
    const vp=page.getViewport({scale:1});
    const pw=vp.width,ph=vp.height;               /* how the page is shown, rotation included */
    const vb=page.view||[0,0,pw,ph];              /* the page box the content stream works in */
    const ux0=vb[0],uy0=vb[1],uw=vb[2]-vb[0],uh=vb[3]-vb[1];
    pages.push({n:p,w:pw,h:ph});

    let tc;
    try{tc=await page.getTextContent({includeMarkedContent:true});}catch(e){tc={items:[]}}
    const items=pageSpaceItems(tc);

    /* pixels, when the page can be drawn */
    let ctx=null,scale=1,vtx=null;
    if(render){
      try{
        const S=Math.min(3,Math.max(1.2,1400/pw));
        const cv=await render(page,S);
        ctx=cv.getContext("2d");scale=S;
        vtx=page.getViewport({scale:S}).transform;
        /* a page that came out blank (a font that never loaded, a render failure) would
           make every line look invisible, so the probe is dropped instead */
        const d0=ctx.getImageData(0,0,cv.width,cv.height).data;
        let ink=0;
        for(let q=0;q<d0.length;q+=4*17)if(d0[q]<210)ink++;
        if(ink<Math.max(6,d0.length/(4*17)*0.0004))ctx=null;
      }catch(e){ctx=null}
    }

    /* hidden marked content: text inside a layer that is switched off */
    const hiddenIds=new Set(hiddenLayers.map(h=>h.id));
    const hiddenText=[];
    let cur=null;
    for(const it of (tc.items||[])){
      if(it.type==="beginMarkedContent"||it.type==="beginMarkedContentProps"){cur=it.id||null;continue}
      if(it.type==="endMarkedContent"){cur=null;continue}
      if(cur&&hiddenIds.has(cur)&&it.str&&it.str.trim())hiddenText.push(it.str);
    }
    if(hiddenText.length)push({kind:"hidden-text",page:p,severity:"high",text:hiddenText.join(" ").slice(0,300),
      label:["Text inside a hidden layer","نص جوه طبقة مخفية"]});

    /* text parked outside the page box */
    if(plDoc){
      const src=pageContents(PDFLib,plDoc,p-1);
      if(src){
        const out=scanOutside(src,uw,uh,2,ux0,uy0);
        for(const run of out){
          push({kind:"offpage",page:p,severity:"high",rect:run.box,noBox:true,run,
            text:"x="+run.x+" y="+run.y+" ("+run.len+" glyphs)",
            label:["Text outside the page at x="+run.x+", y="+run.y,"نص بره حدود الصفحة عند x="+run.x+"، y="+run.y]});
        }
      }
    }

    /* how the pixels look where each run sits: a run that never reaches the screen is
       the whole point of the tool. If most of the page came out flat the render is not
       trustworthy (a font that failed, a viewer quirk) and the probe is dropped. */
    let stats=null;
    if(ctx){
      stats=items.map(it=>pixelStats(ctx,it.box,vtx));
      const flat=stats.filter(st=>st&&st.flat>0.85).length;
      if(items.length>3&&flat/items.length>0.6)stats=null;
    }
    for(let i=0;i<items.length;i++){
      const it=items[i],b=it.box;
      const off=b.x<ux0-1||b.y<uy0-1||b.x+b.w>ux0+uw+1||b.y+b.h>uy0+uh+1;
      if(off)continue;                       /* already reported from the stream */
      if(it.size>0&&it.size<2.2&&it.str.trim().length>3){
        push({kind:"micro",page:p,severity:"medium",rect:b,text:it.str,label:["Text too small to see ("+it.size.toFixed(1)+"pt)","نص أصغر من إنه يتشاف ("+it.size.toFixed(1)+"pt)"]});
        continue;
      }
      const st=stats&&stats[i];
      if(st&&b.w*b.h>4){
        if(st.flat>0.85&&st.tone<64){
          push({kind:"covered",page:p,severity:"high",rect:b,text:it.str,stats:st,label:["Text under a cover","نص تحت تغطية"]});
          continue;
        }
        if(st.flat>0.85&&st.tone>232){
          push({kind:"invisible",page:p,severity:"high",rect:b,text:it.str,stats:st,label:["Invisible text (white or hidden)","نص غير مرئي (أبيض أو مخفي)"]});
          continue;
        }
      }
    }

    /* a page with no text at all is a scan: there is nothing to remove, only pixels to cover */
    if(!items.length){
      push({kind:"scan",page:p,severity:"low",text:"",
        label:["No text layer on this page (a scan or a photo). Draw a box over what you want to hide.","مفيش طبقة نص في الصفحة دي (سكان أو صورة). ارسم مربع فوق اللي عايز تخفيه."]});
    }

    /* personal data, matched on the joined line so a number split across runs is still caught */
    const lines=[];
    /* group by baseline: a new line when the box moves up by more than half its height */
    lines.length=0;
    for(const it of items){
      const cy=it.box.y+it.box.h/2;
      let ln=lines.find(l=>Math.abs(l.cy-cy)<Math.max(2.5,it.box.h*0.55));
      if(!ln){ln={items:[],cy};lines.push(ln)}
      ln.items.push(it);
    }
    for(const ln of lines)ln.items.sort((a,b)=>a.box.x-b.box.x);
    for(const ln of lines){
      let txt="",map=[];
      for(const it of ln.items){
        const s=it.str;
        for(let i=0;i<s.length;i++)map.push(it);
        txt+=s;
      }
      for(const m of findPii(txt)){
        const box=rectOf(map.slice(m.start,m.end).map(it=>[it.box,{x:it.box.x+it.box.w,y:it.box.y+it.box.h}]).flat().map(p=>[p.x,p.y]));
        push({kind:"pii",pii:m.type,page:p,severity:m.sev,rect:box,text:m.text,
          label:[m.label[0]+": "+m.text,m.label[1]+": "+m.text]});
      }
    }

    /* annotations: comments and notes carry text that a black box never touches */
    try{
      const annots=await page.getAnnotations({intent:'display'});
      for(const a of annots){
        const t=a.contentsObj&&a.contentsObj.str?a.contentsObj.str:(a.contents||"");
        if(t&&String(t).trim()){
          const r=a.rect?{x:a.rect[0],y:a.rect[1],w:a.rect[2]-a.rect[0],h:a.rect[3]-a.rect[1]}:null;
          push({kind:"annotation",page:p,severity:"medium",rect:r,text:String(t).slice(0,300),
            label:[(a.subtype||"Note")+" comment: "+String(t).slice(0,120),(a.subtype||"ملاحظة")+" تعليق: "+String(t).slice(0,120)]});
        }
        if(a.fieldValue&&String(a.fieldValue).trim()&&a.subtype==="Widget"){
          push({kind:"formfield",page:p,severity:"medium",text:String(a.fieldValue).slice(0,200),
            label:["Form field value: "+String(a.fieldValue).slice(0,80),"قيمة حقل في النموذج: "+String(a.fieldValue).slice(0,80)]});
        }
      }
    }catch(e){}
  }
  return {findings,pages,numPages:doc.numPages};
}

/* ------------------------------------------------------------------ content stream editing */
function tokenize(src){
  const toks=[],n=src.length;
  const isWS=c=>c===" "||c==="\n"||c==="\r"||c==="\t"||c==="\f"||c==="\0";
  const isDelim=c=>c==="("||c===")"||c==="<"||c===">"||c==="["||c==="]"||c==="{"||c==="}"||c==="/"||c==="%";
  let i=0;
  while(i<n){
    const c=src[i];
    if(isWS(c)){i++;continue}
    if(c==="%"){while(i<n&&src[i]!=="\n"&&src[i]!=="\r")i++;continue}
    if(c==="("){
      let d=1,j=i+1;
      while(j<n&&d>0){const ch=src[j];
        if(ch==="\\"){j+=2;continue}
        if(ch==="(")d++;else if(ch===")")d--;
        j++}
      toks.push({t:"str",s:i,e:j});i=j;continue;
    }
    if(c==="<"&&src[i+1]!=="<"){
      let j=src.indexOf(">",i);j=j<0?n:j+1;toks.push({t:"hex",s:i,e:j});i=j;continue;
    }
    if(c==="<"&&src[i+1]==="<"){toks.push({t:"<<",s:i,e:i+2});i+=2;continue}
    if(c===">"&&src[i+1]===">"){toks.push({t:">>",s:i,e:i+2});i+=2;continue}
    if(c==="["||c==="]"||c==="{"||c==="}"){toks.push({t:c,s:i,e:i+1});i++;continue}
    if(c==="/"){let j=i+1;while(j<n&&!isWS(src[j])&&!isDelim(src[j]))j++;toks.push({t:"name",s:i,e:j});i=j;continue}
    let j=i;
    while(j<n&&!isWS(src[j])&&!isDelim(src[j]))j++;
    const raw=src.slice(i,j);
    if(!raw){i++;continue}
    if(/^[+-]?(\d+\.?\d*|\.\d+)$/.test(raw))toks.push({t:"num",v:parseFloat(raw),s:i,e:j});
    else if(raw==="BI"){
      /* inline image: skip the binary payload up to the EI that closes it */
      let k=j;
      const idm=/\sID[\s]/.exec(src.slice(k,k+200));
      if(idm){k=k+idm.index+idm[0].length;const ei=/\sEI(\s|$)/g;ei.lastIndex=k;const m=ei.exec(src);k=m?m.index+m[0].length:n}
      toks.push({t:"inline",s:i,e:k});i=k;continue;
    }
    else toks.push({t:"op",v:raw,s:i,e:j});
    i=j;
  }
  return toks;
}

/* remove the text-showing operators that paint inside the given boxes.
   the boxes are in page space, the same space the stream works in. */
function stripText(src,boxes,items){
  const pool=(items||[]).slice();
  const toks=tokenize(src);
  const kill=new Array(toks.length).fill(false);
  let ctm=[1,0,0,1,0,0],stack=[],tm=[1,0,0,1,0,0],tlm=[1,0,0,1,0,0],fs=10,TL=0;
  let ops=[];            /* operand tokens since the last operator */
  let opFrom=-1;         /* index in toks of the first operand of the current operator */
  let removedHere=0;
  const hit=box=>boxes.some(b=>overlapFrac(box,b)>0.2||(box.x>=b.x&&box.x<=b.x+b.w&&box.y>=b.y&&box.y<=b.y+b.h));
  const showBox=(m,advance)=>{
    const o=APPLY(m,0,0),p=APPLY(m,advance,0);
    return rectOf([o,p,[o[0],o[1]+fs*0.8],[p[0],p[1]+fs*0.8]]);
  };
  const strLen=arr=>{
    let n=0;
    for(const tk of arr)if(tk.t==="str"||tk.t==="hex")n+=Math.max(1,Math.floor((tk.e-tk.s-2)/2));
    return n;
  };
  const drop=()=>{
    const from=opFrom<0?0:opFrom;
    for(let k=from;k<=kill.length;k++){}
  };
  for(let i=0;i<toks.length;i++){
    const tk=toks[i];
    if(tk.t!=="op"){
      if(tk.t==="<<"){
        let d=1,j=i+1;
        while(j<toks.length&&d>0){if(toks[j].t==="<<")d++;else if(toks[j].t===">>")d--;j++}
        if(opFrom<0)opFrom=i;
        ops.push(...toks.slice(i,j));i=j-1;continue;
      }
      if(opFrom<0)opFrom=i;
      ops.push(tk);continue;
    }
    const op=tk.v;
    const nums=ops.filter(t=>t.t==="num").map(t=>t.v);
    const shows=(op==="Tj"||op==="TJ"||op==="'"||op==='"');
    if(op==="'"||op==='"'){tlm=MUL(tlm,[1,0,0,1,0,-TL]);tm=tlm.slice()}
    if(shows){
      const m=MUL(ctm,tm);
      const n=strLen(ops);
      const o0=APPLY(m,0,0);
      /* pdf.js measured every run exactly; take the nearest one that starts here */
      let box=null,best=9;
      for(let k=0;k<pool.length;k++){
        const it=pool[k],d=Math.hypot(it.box.x-o0[0],it.box.y-o0[1]);
        if(d<best){best=d;box=it.box}
      }
      if(box&&best<3)pool.splice(pool.indexOf(box),1);
      else box=showBox(m,n*fs*0.5);
      if(hit(box)){
        const from=opFrom<0?i:opFrom;
        for(let k=from;k<=i;k++)kill[k]=true;
        removedHere++;
      }
    }
    if(op==="q")stack.push(ctm.slice());
    else if(op==="Q"){if(stack.length)ctm=stack.pop()}
    else if(op==="cm"&&nums.length>=6)ctm=MUL(ctm,nums.slice(-6));
    else if(op==="BT"){tm=[1,0,0,1,0,0];tlm=tm.slice()}
    else if(op==="Tm"&&nums.length>=6){tm=nums.slice(-6);tlm=tm.slice()}
    else if(op==="Td"&&nums.length>=2){const[a,b]=nums.slice(-2);tlm=MUL(tlm,[1,0,0,1,a,b]);tm=tlm.slice()}
    else if(op==="TD"&&nums.length>=2){const[a,b]=nums.slice(-2);TL=-b;tlm=MUL(tlm,[1,0,0,1,a,b]);tm=tlm.slice()}
    else if(op==="T*"){tlm=MUL(tlm,[1,0,0,1,0,-TL]);tm=tlm.slice()}
    else if(op==="TL"&&nums.length)TL=nums[nums.length-1];
    else if(op==="Tf"&&nums.length)fs=Math.abs(nums[nums.length-1])||fs;
    ops=[];opFrom=-1;
  }
  if(!removedHere)return {out:src,removed:0};
  let out="";
  for(let i=0;i<toks.length;i++)if(!kill[i])out+=src.slice(toks[i].s,toks[i].e)+" ";
  return {out,removed:removedHere};
}

/* text the page never shows because it sits outside the page box: the viewer clips it,
   pdf.js drops it, and a copy of the file still carries it. This reads the stream itself. */
function scanOutside(src,w,h,pad,x0,y0){
  const toks=tokenize(src);
  const out=[];
  let ctm=[1,0,0,1,0,0],stack=[],tm=[1,0,0,1,0,0],tlm=[1,0,0,1,0,0],fs=10,TL=0;
  let ops=[],opFrom=-1;
  const bx=x0||0,by=y0||0;
  const inside=p=>p[0]>=bx-pad&&p[1]>=by-pad&&p[0]<=bx+w+pad&&p[1]<=by+h+pad;
  const strLen=arr=>{let n=0;for(const tk of arr)if(tk.t==="str"||tk.t==="hex")n+=Math.max(1,Math.floor((tk.e-tk.s-2)/2));return n};
  for(let i=0;i<toks.length;i++){
    const tk=toks[i];
    if(tk.t!=="op"){
      if(tk.t==="<<"){let d=1,j=i+1;while(j<toks.length&&d>0){if(toks[j].t==="<<")d++;else if(toks[j].t===">>")d--;j++}if(opFrom<0)opFrom=i;ops.push(...toks.slice(i,j));i=j-1;continue}
      if(opFrom<0)opFrom=i;ops.push(tk);continue;
    }
    const op=tk.v,nums=ops.filter(t=>t.t==="num").map(t=>t.v);
    if(op==="'"||op==='"'){tlm=MUL(tlm,[1,0,0,1,0,-TL]);tm=tlm.slice()}
    if(op==="Tj"||op==="TJ"||op==="'"||op==='"'){
      const m=MUL(ctm,tm),o=APPLY(m,0,0);
      const adv=strLen(ops)*fs*0.5,p=APPLY(m,adv,0);
      if(!inside(o))out.push({
        x:Math.round(o[0]),y:Math.round(o[1]),len:strLen(ops),fs:Math.round(fs*10)/10,
        box:{x:Math.min(o[0],p[0])-1,y:Math.min(o[1],p[1])-fs*0.25,w:Math.abs(p[0]-o[0])+fs*0.5,h:fs*1.25},
      });
    }
    if(op==="q")stack.push(ctm.slice());
    else if(op==="Q"){if(stack.length)ctm=stack.pop()}
    else if(op==="cm"&&nums.length>=6)ctm=MUL(ctm,nums.slice(-6));
    else if(op==="BT"){tm=[1,0,0,1,0,0];tlm=tm.slice()}
    else if(op==="Tm"&&nums.length>=6){tm=nums.slice(-6);tlm=tm.slice()}
    else if(op==="Td"&&nums.length>=2){const[a,b]=nums.slice(-2);tlm=MUL(tlm,[1,0,0,1,a,b]);tm=tlm.slice()}
    else if(op==="TD"&&nums.length>=2){const[a,b]=nums.slice(-2);TL=-b;tlm=MUL(tlm,[1,0,0,1,a,b]);tm=tlm.slice()}
    else if(op==="T*"){tlm=MUL(tlm,[1,0,0,1,0,-TL]);tm=tlm.slice()}
    else if(op==="TL"&&nums.length)TL=nums[nums.length-1];
    else if(op==="Tf"&&nums.length)fs=Math.abs(nums[nums.length-1])||fs;
    ops=[];opFrom=-1;
  }
  return out;
}

/* ------------------------------------------------------------------ redaction */
async function redactPdf(opts){
  const {bytes,PDFLib,pdfjsLib,render,plan,stripMeta=true,blackBoxes=true,removeComments=true}=opts;
  const {PDFName,PDFArray,PDFDict,PDFRawStream,PDFDocument,decodePDFRawStream,PDFNumber}=PDFLib;
  const doc=await PDFDocument.load(bytes,{ignoreEncryption:true,updateMetadata:false});
  const ctx=doc.context;
  const report={streamsEdited:0,opsRemoved:0,boxesDrawn:0,skippedPages:[],metaCleared:0,attachments:0,comments:0};
  const byPage=new Map();
  for(const r of plan)if(r.rect&&r.rect.w>0.5&&r.rect.h>0.5){
    if(!byPage.has(r.page))byPage.set(r.page,[]);
    byPage.get(r.page).push({x:r.rect.x,y:r.rect.y,w:r.rect.w,h:r.rect.h,noBox:!!r.noBox});
  }

  const itemsByPage=new Map();
  for(const pageNo of byPage.keys()){
    try{
      const pg=await pdfjsLib.getPage(pageNo);
      const vp=pg.getViewport({scale:1});
      const tc=await pg.getTextContent();
      itemsByPage.set(pageNo,pageSpaceItems(tc));
    }catch(e){}
  }
  const streamOf=ref=>{
    const s=ctx.lookup(ref);
    if(s instanceof PDFRawStream){
      try{return decodePDFRawStream(s).decode()}catch(e){return null}
    }
    return null;
  };
  const flattenFilters=()=>{};
  for(const [pageNo,rects] of byPage){
    const page=doc.getPage(pageNo-1);
    const contentsRef=page.node.get(PDFName.of("Contents"));
    const resolved=ctx.lookup(contentsRef);
    let refs=[];
    if(resolved instanceof PDFArray)refs=resolved.asArray().slice();
    else if(contentsRef)refs=[contentsRef];
    let joined="",ok=true;
    for(const r of refs){
      const b=streamOf(r);
      if(!b){ok=false;break}
      joined+=latin1(b)+"\n";
    }
    if(!ok){report.skippedPages.push(pageNo);continue}
    const res=stripText(joined,rects,itemsByPage.get(pageNo)||[]);
    report.opsRemoved+=res.removed;
    if(res.removed){
      const fresh=ctx.flateStream(bytesOf(res.out));
      page.node.set(PDFName.of("Contents"),ctx.register(fresh));
      report.streamsEdited++;
    }
    if(blackBoxes){
      for(const b of rects){
        if(b.noBox)continue;                       /* hidden text gets no visible mark */
        page.drawRectangle({x:b.x,y:b.y,width:b.w,height:b.h,color:PDFLib.rgb(0,0,0)});report.boxesDrawn++;
      }
    }
  }
  /* the parts of a file that no black box reaches */
  if(stripMeta){
    try{
      const info=doc.getInfoDict();
      for(const k of ["Title","Author","Subject","Keywords","Creator","Producer","CreationDate","ModDate","Trapped"]){
        if(info.has(PDFName.of(k))){info.delete(PDFName.of(k));report.metaCleared++}
      }
      if(doc.catalog.has(PDFName.of("Metadata"))){doc.catalog.delete(PDFName.of("Metadata"));report.metaCleared++}
      const names=doc.catalog.lookup(PDFName.of("Names"),PDFDict);
      if(names&&names.has(PDFName.of("EmbeddedFiles"))){names.delete(PDFName.of("EmbeddedFiles"));report.attachments++}
      if(doc.catalog.has(PDFName.of("OpenAction"))){doc.catalog.delete(PDFName.of("OpenAction"))}
      const af=doc.catalog.lookup(PDFName.of("AcroForm"),PDFDict);
      if(af&&af.has(PDFName.of("XFA"))){af.delete(PDFName.of("XFA"))}
      if(af&&af.has(PDFName.of("NeedAppearances")))af.delete(PDFName.of("NeedAppearances"));
    }catch(e){}
  }
  if(removeComments){
    for(let i=0;i<doc.getPageCount();i++){
      const page=doc.getPage(i);
      const annotsRef=page.node.get(PDFName.of("Annots"));
      const annots=annotsRef?ctx.lookup(annotsRef):null;
      if(!(annots instanceof PDFArray))continue;
      const keep=[];
      for(const ref of annots.asArray()){
        const a=ctx.lookup(ref);
        const sub=a&&a.get?String(a.get(PDFName.of("Subtype"))):"";
        const hasText=a&&a.has&&a.has(PDFName.of("Contents"));
        const markup=/Text|FreeText|Popup|Highlight|Underline|Squiggly|StrikeOut|Stamp|Ink|Square|Circle|Line|Caret/.test(sub);
        if(markup&&hasText){report.comments++;continue}
        keep.push(ref);
      }
      if(keep.length!==annots.asArray().length)page.node.set(PDFName.of("Annots"),ctx.obj(keep));
    }
  }
  const out=await doc.save({useObjectStreams:true});
  return {bytes:out,report};
}

/* check the result: does any text still sit inside a redacted area? */
async function verifyPdf(opts){
  const {bytes,pdfjsLib,plan}=opts;
  const doc=await pdfjsLib.getDocument({data:bytes.slice?bytes.slice(0):bytes,isEvalSupported:false}).promise;
  const left=[];
  for(const r of plan){
    if(!r.rect||r.rect.w<1)continue;
    const page=await doc.getPage(r.page);
    const vp=page.getViewport({scale:1});
    const tc=await page.getTextContent();
    const items=pageSpaceItems(tc);
    const hits=items.filter(it=>overlapFrac(it.box,r.rect)>0.05||overlapFrac(r.rect,it.box)>0.6);
    for(const h of hits)left.push({page:r.page,text:h.str,rect:r.rect});
  }
  return left;
}

/* ------------------------------------------------------------------ images */
/* a picture has no text layer, so what is left to find is what the camera and the editor
   wrote into the file, and whether a box on the picture is really opaque */
function exifFields(bytes){
  const out=[];
  const u8=bytes;
  const view=new DataView(u8.buffer,u8.byteOffset,u8.byteLength);
  const tagNames={0x010E:"Description",0x010F:"Camera make",0x0110:"Camera model",0x0112:"Orientation",0x011A:"X resolution",
    0x0131:"Software",0x0132:"Date taken",0x013B:"Artist",0x8298:"Copyright",0x9286:"User comment",0x8825:"GPS location",
    0xA002:"Width",0xA003:"Height",0x9003:"Date taken",0x9C9B:"Title",0x9C9C:"Comment",0x9C9D:"Author",0x9C9E:"Keywords"};
  const gpsNames={0:"GPS version",1:"GPS latitude ref",2:"GPS latitude",3:"GPS longitude ref",4:"GPS longitude",5:"GPS altitude",6:"GPS time",29:"GPS date"};
  const str=(o,n)=>{let t="";for(let i=0;i<n;i++){const c=u8[o+i];if(!c)break;t+=String.fromCharCode(c)}return t.trim()};
  /* jpeg: walk the segments for APP1/Exif and XMP */
  if(u8[0]===0xFF&&u8[1]===0xD8){
    let p2=2;
    while(p2<u8.length-4){
      if(u8[p2]!==0xFF){p2++;continue}
      const marker=u8[p2+1],len=(u8[p2+2]<<8)|u8[p2+3];
      if(marker===0xE1){
        const seg=str(p2+4,Math.min(len-2,40));
        if(seg.indexOf("Exif")===0)readTiff(p2+10,len-2-6);
        else if(seg.indexOf("http://ns.adobe.com/xap")===0){
          const xml=str(p2+4,len-2);
          const grab=(tag)=>{const m=new RegExp("<"+tag+"[^>]*>([^<]{1,200})</"+tag+">").exec(xml);return m?m[1]:""};
          for(const [tag,label] of [["dc:creator","Author (XMP)"],["xmp:CreatorTool","Software (XMP)"],["photoshop:Credit","Credit (XMP)"],["dc:description","Description (XMP)"]]){
            const v=grab(tag);if(v)out.push([label,v]);
          }
        }
      }
      if(marker===0xDA)break;
      p2+=2+len;
    }
  }
  function readTiff(base,len){
    try{
      const le=u8[base]===0x49;
      const g16=o=>le?(u8[o]|(u8[o+1]<<8)):((u8[o]<<8)|u8[o+1]);
      const g32=o=>le?(u8[o]|(u8[o+1]<<8)|(u8[o+2]<<16)|(u8[o+3]<<24))>>>0:((u8[o]<<24)|(u8[o+1]<<16)|(u8[o+2]<<8)|u8[o+3])>>>0;
      const ifd0=base+g32(base+4);
      const readIfd=(at,map,depth)=>{
        const n=g16(at);
        for(let i=0;i<n;i++){
          const e=at+2+i*12,tag=g16(e),type=g16(e+2),count=g32(e+4);
          const size={1:1,2:1,3:2,4:4,5:8,7:1,9:4,10:8}[type]||1;
          const total=size*count;
          const vo=total<=4?e+8:base+g32(e+8);
          const name=map[tag];
          if(!name)continue;
          let val="";
          if(type===2)val=str(vo,Math.min(count,120));
          else if(type===3)val=String(g16(vo));
          else if(type===4)val=String(g32(vo));
          else if(type===5&&count>=1){const num=g32(vo),den=g32(vo+4);val=den?(num/den).toFixed(3):"";}
          if(val&&val!=="0")out.push([name,val]);
        }
        return n;
      };
      readIfd(ifd0,tagNames);
      /* gps lives in its own ifd */
      const n0=g16(ifd0);
      for(let i=0;i<n0;i++){
        const e=ifd0+2+i*12;
        if(g16(e)===0x8825){const gp=base+g32(e+8);readIfd(gp,gpsNames);break}
      }
    }catch(e){}
  }
  /* png: tEXt / iTXt / zTXt chunks and eXIf */
  if(u8[0]===0x89&&u8[1]===0x50){
    let p3=8;
    while(p3<u8.length-8){
      const len=(u8[p3]<<24)|(u8[p3+1]<<16)|(u8[p3+2]<<8)|u8[p3+3];
      const type=str(p3+4,4);
      if(type==="tEXt"||type==="iTXt"){
        const body=str(p3+8,Math.min(len,300));
        const i=body.indexOf("\0");
        if(i>0)out.push([body.slice(0,i),(type==="iTXt"?body.slice(i+3):body.slice(i+1)).slice(0,200)]);
      }
      if(type==="eXIf")readTiff(p3+8,len);
      if(type==="IEND")break;
      p3+=12+len;
    }
  }
  return out;
}

/* covers on a picture. A solid box hides the pixels for good; a box drawn at 45% leaves the
   text readable underneath, which is the mistake this tool exists to catch. The search is for
   flat rectangles: a run of cells that do not vary and are not the page colour. */
function darkRegions(ctx,w,h){
  const d=ctx.getImageData(0,0,w,h).data;
  const step=Math.max(2,Math.round(Math.min(w,h)/300));
  const cols=Math.floor(w/step),rows=Math.floor(h/step);
  if(cols<8||rows<8)return [];
  const lum=new Float32Array(cols*rows);
  for(let y=0;y<rows;y++)for(let x=0;x<cols;x++){
    const i=((y*step)*w+x*step)*4;
    lum[y*cols+x]=0.299*d[i]+0.587*d[i+1]+0.114*d[i+2];
  }
  /* a cell counts when it is darker than paper and its neighbourhood is even */
  const flat=new Uint8Array(cols*rows);
  for(let y=0;y<rows;y++)for(let x=0;x<cols;x++){
    const k=y*cols+x;
    if(lum[k]>215)continue;
    let mn=255,mx=0;
    for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){
      const nx=x+dx,ny=y+dy;
      if(nx<0||ny<0||nx>=cols||ny>=rows)continue;
      const v=lum[ny*cols+nx];
      if(v<mn)mn=v;if(v>mx)mx=v;
    }
    if(mx-mn<14)flat[k]=1;
  }
  const seen=new Uint8Array(cols*rows),out=[];
  for(let y=0;y<rows;y++)for(let x=0;x<cols;x++){
    const k=y*cols+x;
    if(!flat[k]||seen[k])continue;
    let stack=[k],minx=x,maxx=x,miny=y,maxy=y,count=0;
    while(stack.length){
      const c=stack.pop();
      if(seen[c])continue;
      seen[c]=1;
      if(!flat[c])continue;
      count++;
      const cx=c%cols,cy=(c-cx)/cols;
      if(cx<minx)minx=cx;if(cx>maxx)maxx=cx;if(cy<miny)miny=cy;if(cy>maxy)maxy=cy;
      if(cx>0)stack.push(c-1);if(cx<cols-1)stack.push(c+1);
      if(cy>0)stack.push(c-cols);if(cy<rows-1)stack.push(c+cols);
    }
    const bw=(maxx-minx+1)*step,bh=(maxy-miny+1)*step;
    const boxArea=(maxx-minx+1)*(maxy-miny+1);
    if(count<30)continue;
    if(count/boxArea<0.88)continue;                 /* not a rectangle, so not a drawn box */
    if(bw<w*0.05||bh<h*0.008||bh<7)continue;
    if(bw/bh<1.6||bw/bh>80)continue;
    if(bw*bh>w*h*0.4)continue;
    /* a photo has dark shapes at its edges; a drawn box sits inside the frame */
    const x0=minx*step,y0=miny*step;
    if(x0<w*0.01||y0<h*0.01||x0+bw>w*0.99||y0+bh>h*0.99)continue;
    const box={x:x0,y:y0,w:bw,h:bh};
    const st=boxStats(ctx,box);
    if(st.mean>95||st.std>10)continue;
    /* and it has to be clearly darker than what surrounds it */
    const frame=[];
    const push2=(fx,fy)=>{if(fx<0||fy<0||fx>=w||fy>=h)return;const i=(Math.round(fy)*w+Math.round(fx))*4;frame.push(0.299*d[i]+0.587*d[i+1]+0.114*d[i+2])};
    for(let k=0;k<20;k++){
      const fx=x0+bw*k/19;
      push2(fx,y0-3);push2(fx,y0+bh+3);
      const fy=y0+bh*k/19;
      push2(x0-3,fy);push2(x0+bw+3,fy);
    }
    const around=frame.length?frame.reduce((a,b)=>a+b,0)/frame.length:255;
    if(around-st.mean<40)continue;
    out.push(box);
  }
  return out.slice(0,40);
}
/* a translucent cover: a wide band of one tone with darker strokes still visible inside it.
   This is the case a person cannot see on a phone screen and a reader can still read. */
function toneBands(ctx,w,h){
  const d=ctx.getImageData(0,0,w,h).data;
  const step=Math.max(2,Math.round(Math.min(w,h)/300));
  const cols=Math.floor(w/step),rows=Math.floor(h/step);
  const lum=new Float32Array(cols*rows);
  for(let y=0;y<rows;y++)for(let x=0;x<cols;x++){
    const i=((y*step)*w+x*step)*4;
    lum[y*cols+x]=0.299*d[i]+0.587*d[i+1]+0.114*d[i+2];
  }
  const rows2=[];
  for(let y=0;y<rows;y++){
    const hist=new Float32Array(13);
    for(let x=0;x<cols;x++){const v=lum[y*cols+x];if(v<208)hist[Math.min(12,Math.floor(v/16))]++}
    let bi=-1,best=0;
    for(let i=3;i<12;i++)if(hist[i]>best){best=hist[i];bi=i}
    if(bi<0||best/cols<0.3){rows2.push(null);continue}
    const tone=bi*16+8;
    let minx=cols,maxx=-1,count=0;
    for(let x=0;x<cols;x++){const v=lum[y*cols+x];if(Math.abs(v-tone)<=26){count++;if(x<minx)minx=x;if(x>maxx)maxx=x}}
    if(maxx<0||count/cols<0.3||(maxx-minx)<cols*0.35){rows2.push(null);continue}
    rows2.push({tone,minx,maxx,count});
  }
  const bands=[];
  let cur=null;
  for(let y=0;y<rows;y++){
    const rt=rows2[y];
    if(rt&&(!cur||Math.abs(cur.tone-rt.tone)<=20)){if(!cur)cur={y0:y,y1:y,tone:rt.tone,minx:rt.minx,maxx:rt.maxx};else{cur.y1=y;cur.minx=Math.min(cur.minx,rt.minx);cur.maxx=Math.max(cur.maxx,rt.maxx)}}
    else{if(cur&&cur.y1-cur.y0>=2)bands.push(cur);cur=rt?{y0:y,y1:y,tone:rt.tone,minx:rt.minx,maxx:rt.maxx}:null}
  }
  if(cur&&cur.y1-cur.y0>=2)bands.push(cur);
  const out=[];
  for(const b of bands){
    const x0=b.minx*step,x1=(b.maxx+1)*step,y0=b.y0*step,y1=(b.y1+1)*step;
    if((y1-y0)<h*0.006||(y1-y0)>h*0.09)continue;      /* a cover is a thin band, not half the picture */
    /* a drawn band starts and ends abruptly; a sky or a wall fades */
    const toneAt=(yy)=>{let s2=0,n2=0;for(let x=x0;x<x1;x+=3){const i=(Math.round(yy)*w+x)*4;s2+=0.299*d[i]+0.587*d[i+1]+0.114*d[i+2];n2++}return n2?s2/n2:0};
    const above=y0-4>=0?toneAt(y0-4):null,below=y1+4<h?toneAt(y1+4):null;
    const contrast=Math.max(above===null?-999:Math.abs(above-b.tone),below===null?-999:Math.abs(below-b.tone));
    if(contrast<25)continue;
    let dark=0,total=0;
    for(let y=y0;y<y1;y+=2)for(let x=x0;x<x1;x+=2){
      const i=(y*w+x)*4;const l=0.299*d[i]+0.587*d[i+1]+0.114*d[i+2];
      total++;if(l<b.tone-22)dark++;
    }
    if(!total)continue;
    const structure=dark/total;
    if(structure<0.02||structure>0.4)continue;    /* plain, or a photo: not a drawn cover */
    out.push({x:x0,y:y0,w:x1-x0,h:y1-y0,structure,tone:b.tone});
  }
  return out.slice(0,20);
}
/* what the inside of a box looks like: even means the pixels are gone, structured means
   the thing under the box is still there */
function boxStats(ctx,r){
  const ix=r.x+Math.max(2,r.w*0.12),iy=r.y+Math.max(2,r.h*0.12);
  const iw=Math.max(1,r.w*0.76),ih=Math.max(1,r.h*0.76);
  const d=ctx.getImageData(Math.round(ix),Math.round(iy),Math.round(iw),Math.round(ih)).data;
  let sum=0,sum2=0,n=0;
  for(let i=0;i<d.length;i+=4){const l=0.299*d[i]+0.587*d[i+1]+0.114*d[i+2];sum+=l;sum2+=l*l;n++}
  const mean=sum/n;
  return {mean,std:Math.sqrt(Math.max(0,sum2/n-mean*mean))};
}
async function analyzeImage(opts){
  const {bytes,canvas}=opts;
  const findings=[];
  const push=f=>{f.id="f"+findings.length;findings.push(f);return f};
  const ctx=canvas.getContext("2d");
  for(const [field,value] of exifFields(bytes)){
    push({kind:"metadata",page:1,severity:/GPS|Author|Artist|Copyright|Comment|Description/i.test(field)?"high":"medium",
      field,text:String(value).slice(0,200),label:[field,field]});
  }
  const w=canvas.width,h=canvas.height;
  for(const r of darkRegions(ctx,w,h)){
    const st=boxStats(ctx,r);
    const seeThrough=st.std>=12;
    push({kind:seeThrough?"weak-cover":"cover",page:1,severity:seeThrough?"high":"medium",rect:r,stats:st,
      label:seeThrough
        ?["Cover is see-through: something still shows under it","التغطية شفافة: لسه فيه حاجة باينة تحتها"]
        :["Solid box on the picture (pixels under it are gone from this copy)","مربع صريح على الصورة (البكسلات اللي تحته مش موجودة في النسخة دي)"]});
  }
  for(const r of toneBands(ctx,w,h)){
    push({kind:"weak-cover",page:1,severity:"high",rect:r,stats:{mean:r.tone},
      label:["Cover is see-through: writing still shows under it","التغطية شفافة: الكتابة لسه باينة تحتها"]});
  }
  return {findings,pages:[{n:1,w,h}],numPages:1};
}

/* last resort: draw the pages as pictures, so nothing in them can be read as text any more */
async function flattenPages(opts){
  const {bytes,PDFLib,pdfjsLib,render,pages}=opts;
  const src=await PDFLib.PDFDocument.load(bytes,{ignoreEncryption:true,updateMetadata:false});
  const out=await PDFLib.PDFDocument.create();
  const js=await pdfjsLib.getDocument({data:bytes.slice?bytes.slice(0):bytes,isEvalSupported:false}).promise;
  const set=new Set(pages);
  for(let i=0;i<src.getPageCount();i++){
    if(!set.has(i+1)){
      const [copy]=await out.copyPages(src,[i]);
      out.addPage(copy);
      continue;
    }
    const page=await js.getPage(i+1);
    const vp=page.getViewport({scale:2});
    const cv=await render(page,2);
    const data=cv.toDataURL?cv.toDataURL("image/jpeg",0.9):null;
    const bin=atob(data.split(",")[1]);
    const arr=new Uint8Array(bin.length);
    for(let k=0;k<bin.length;k++)arr[k]=bin.charCodeAt(k);
    const img=await out.embedJpg(arr);
    const size=src.getPage(i).getSize();
    const p2=out.addPage([size.width,size.height]);
    p2.drawImage(img,{x:0,y:0,width:size.width,height:size.height});
  }
  return await out.save();
}

RD.exifFields=exifFields;
RD.darkRegions=darkRegions;
RD.boxStats=boxStats;
RD.toneBands=toneBands;
RD.analyzeImage=analyzeImage;
RD.flattenPages=flattenPages;
RD.analyzePdf=analyzePdf;
RD.redactPdf=redactPdf;
RD.verifyPdf=verifyPdf;
RD._internal={tokenize,stripText,scanOutside,MUL,APPLY,inv,pageSpaceItems,pixelStats,rectOf,overlapFrac,latin1,bytesOf};
})();
/* ------------------------------------------------------------------ the tool */
(()=>{
"use strict";
const W=window,I=W.IMPL=W.IMPL||{};
const T=(en,ar)=>(W.PLT?W.PLT(en,ar):en);
const $=(s,r=document)=>r.querySelector(s);
const E=s=>String(s).replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
const kb=n=>n<1024?n+" B":n<1048576?Math.round(n/1024)+" KB":(n/1048576).toFixed(1)+" MB";
const AR=()=>{try{return document.documentElement.lang==="ar"}catch(e){return false}};

/* the same libraries the other PDF tools use, from the same place */
const load=(u,k)=>W[k]?Promise.resolve():new Promise((ok,no)=>{
  const s=document.createElement("script");s.src=u;s.onload=ok;s.onerror=()=>no(Error(T("Could not load the PDF engine. Check your connection.","مش قادر أحمّل محرك PDF. اتأكد من الاتصال.")));document.head.append(s)});
const LIB=async()=>{await load("https://cdn.jsdelivr.net/npm/@cantoo/pdf-lib@2.2.1/dist/pdf-lib.min.js","PDFLib");return W.PDFLib};
const JS=async()=>{
  await load("https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js","pdfjsLib");
  const P=W.pdfjsLib;
  if(!P.GlobalWorkerOptions.workerSrc.startsWith("blob")){
    const w=await(await fetch("https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js")).text();
    P.GlobalWorkerOptions.workerSrc=URL.createObjectURL(new Blob([w],{type:"text/javascript"}));
  }
  return P;
};

const CSS=`
.rd{display:grid;gap:16px}
.rd-drop{display:grid;justify-items:center;gap:8px;padding:26px 18px;border:2px dashed var(--line);border-radius:16px;background:var(--soft);text-align:center;cursor:pointer}
.rd-drop.hot{border-color:var(--brand);background:color-mix(in srgb,var(--brand) 7%,var(--soft))}
.rd-drop b{font-size:1.05rem}
.rd-drop span{color:var(--mute);font-size:.9rem}
.rd-drop input{display:none}
.rd-bar{display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:space-between}
.rd-file{display:flex;gap:10px;align-items:center;min-width:0}
.rd-file b{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:44vw}
.rd-file span{color:var(--mute);font-size:.85rem}
.rd-sum{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.rd-chip{display:inline-flex;gap:6px;align-items:center;padding:6px 12px;border-radius:99px;font-size:.85rem;font-weight:700;border:1px solid var(--line);background:var(--panel)}
.rd-chip.high{background:#fdecec;border-color:#f3bcbc;color:#a11414}
.rd-chip.medium{background:#fff4e0;border-color:#f0d3a2;color:#8a5300}
.rd-chip.low,.rd-chip.info{background:var(--soft);color:var(--mute)}
.rd-chip.ok{background:#e7f6ee;border-color:#b7e3c8;color:#12643c}
[data-theme=dark] .rd-chip.high{background:#3a1717;border-color:#6b2a2a;color:#ffb4b4}
[data-theme=dark] .rd-chip.medium{background:#3a2a12;border-color:#6b5228;color:#ffd79a}
[data-theme=dark] .rd-chip.ok{background:#12301f;border-color:#245c3a;color:#9be3b8}
.rd-body{display:grid;gap:16px;grid-template-columns:minmax(0,1.15fr) minmax(0,1fr)}
@media(max-width:860px){.rd-body{grid-template-columns:1fr}}
.rd-view{display:grid;gap:8px;align-content:start;padding:12px;border:1px solid var(--line);border-radius:14px;background:var(--soft)}
.rd-stage{position:relative;line-height:0;justify-self:center;max-width:100%}
.rd-stage canvas{max-width:100%;height:auto;border-radius:8px;box-shadow:0 6px 18px rgba(15,23,42,.10);touch-action:none;cursor:crosshair}
.rd-layer{position:absolute;inset:0}
.rd-box{position:absolute;border:2px solid #d92d20;border-radius:3px;background:rgba(217,45,32,.14);cursor:pointer}
.rd-box.medium{border-color:#d98600;background:rgba(217,134,0,.14)}
.rd-box.off{border-style:dashed;opacity:.45;background:transparent}
.rd-box.manual{border-color:var(--brand);background:rgba(43,78,255,.16)}
.rd-box.flash{animation:rdflash 1s ease 2}
@keyframes rdflash{50%{background:rgba(217,45,32,.55)}}
.rd-pager{display:flex;gap:8px;align-items:center;justify-content:center;font-size:.9rem;color:var(--mute)}
.rd-list{display:grid;gap:8px;align-content:start;padding-inline-end:4px}
.rd-item{display:grid;grid-template-columns:auto 1fr auto;gap:10px;align-items:start;padding:10px 12px;border:1px solid var(--line);border-radius:12px;background:var(--panel);cursor:pointer}
.rd-item:hover{border-color:var(--brand)}
.rd-item.checked{border-color:#c9d3ff;background:color-mix(in srgb,var(--brand) 5%,var(--panel))}
.rd-item input{margin-top:3px;width:17px;height:17px;accent-color:var(--brand)}
.rd-item .t{font-weight:600;font-size:.94rem;line-height:1.45;overflow-wrap:anywhere}
.rd-item .s{color:var(--mute);font-size:.82rem;margin-top:2px;overflow-wrap:anywhere}
.rd-item .p{font-size:.76rem;color:var(--mute);white-space:nowrap;background:var(--soft);border-radius:99px;padding:3px 9px}
.rd-actions{display:flex;flex-wrap:wrap;gap:10px;align-items:center;padding-top:4px;border-top:1px solid var(--line)}
.rd-note{padding:12px 14px;border:1px solid var(--line);border-inline-start:4px solid var(--brand);border-radius:10px;background:var(--soft);font-size:.9rem;line-height:1.65}
.rd-note.warn{border-inline-start-color:#d92d20}
.rd-out{display:grid;gap:10px;padding:14px;border:1px solid #b7e3c8;border-radius:14px;background:#f2fbf6}
[data-theme=dark] .rd-out{border-color:#245c3a;background:#12261b}
.rd-out a{font-weight:700;color:#12643c;text-decoration:underline}
[data-theme=dark] .rd-out a{color:#9be3b8}
.rd-out ul{margin:6px 0 0;padding-inline-start:18px;font-size:.88rem;line-height:1.6;color:var(--ink)}
.rd-bar2{display:flex;gap:8px;flex-wrap:wrap}
.rd-prog{font-size:.88rem;color:var(--mute)}
.rd-empty{color:var(--mute);font-size:.9rem;padding:8px 2px}
`;

function installCss(){
  if(document.getElementById("rd-css"))return;
  const s=document.createElement("style");s.id="rd-css";s.textContent=CSS;document.head.append(s);
}

/* a sample file, built in the browser: text, a black box painted over it, white-on-white
   text and a national ID. It is the fastest way to see what the tool does. */
async function samplePdf(PDFLib){
  const {PDFDocument,StandardFonts,rgb}=PDFLib;
  const d=await PDFDocument.create();
  d.setTitle("Sample invoice");
  d.setAuthor("Sample Company");
  const f=await d.embedFont(StandardFonts.Helvetica);
  const p=d.addPage([595,842]);
  p.drawText("Invoice 2026-118",{x:56,y:780,size:20,font:f,color:rgb(0,0,0)});
  p.drawText("Client: Ahmed Mohamed Ali",{x:56,y:720,size:12,font:f});
  p.drawText("National ID: 29807151234567",{x:56,y:700,size:12,font:f});
  p.drawText("Mobile: 01012345678",{x:56,y:680,size:12,font:f});
  p.drawText("Email: ahmed.ali@example.com",{x:56,y:660,size:12,font:f});
  p.drawText("Total paid: 47,500 EGP",{x:56,y:600,size:12,font:f});
  p.drawRectangle({x:52,y:596,width:190,height:20,color:rgb(0,0,0)});
  p.drawText("Internal note: transfer to account 3321.",{x:56,y:540,size:12,font:f,color:rgb(1,1,1)});
  p.drawText("Thank you for your business.",{x:56,y:120,size:12,font:f});
  return new Uint8Array(await d.save());
}

I["redact-doctor"]=el=>{
  installCss();
  el.className="stage live";
  el.innerHTML=`
  <div class="rd">
    <label class="rd-drop" id="drop">
      <input type="file" id="file" accept="application/pdf,.pdf,image/*">
      <b>${E(T("Drop a PDF or a picture","اسحب ملف PDF أو صورة"))}</b>
      <span>${E(T("It opens on your device. Nothing is uploaded.","الملف بيتفتح على جهازك. مفيش أي حاجة بتترفع."))}</span>
    </label>
    <div class="rd-bar2">
      <button type="button" id="sample">${E(T("Try a sample file","جرّب ملف تجريبي"))}</button>
      <span class="rd-prog" id="prog"></span>
    </div>
    <div id="work" hidden></div>
  </div>`;

  const drop=$("#drop",el),fileIn=$("#file",el),prog=$("#prog",el),work=$("#work",el);
  const st={kind:null,bytes:null,name:"",pdf:null,PDFLib:null,pdfjsLib:null,pages:[],findings:[],checked:new Set(),manual:[],page:1,scale:1,canvas:null,renderTask:null};

  drop.addEventListener("dragover",e=>{e.preventDefault();drop.classList.add("hot")});
  drop.addEventListener("dragleave",()=>drop.classList.remove("hot"));
  drop.addEventListener("drop",e=>{e.preventDefault();drop.classList.remove("hot");const f=e.dataTransfer.files&&e.dataTransfer.files[0];if(f)start(f)});
  fileIn.addEventListener("change",()=>{const f=fileIn.files&&fileIn.files[0];if(f)start(f)});
  $("#sample",el).addEventListener("click",async()=>{
    prog.textContent=T("Building the sample…","بجهّز الملف التجريبي…");
    try{
      const P=await LIB();
      const bytes=await samplePdf(P);
      await startBytes(bytes,"sample-invoice.pdf","application/pdf");
    }catch(e){prog.textContent=e.message}
  });

  async function start(file){await startBytes(new Uint8Array(await file.arrayBuffer()),file.name,file.type)}

  async function startBytes(bytes,name,type){
    st.bytes=bytes;st.name=name||"file";
    st.kind=/pdf/i.test(type)||/\.pdf$/i.test(name)?"pdf":"image";
    st.findings=[];st.checked=new Set();st.manual=[];st.page=1;st.pdf=null;
    work.hidden=false;
    work.innerHTML=`<div class="rd-prog" id="scan">${E(T("Reading the file…","بقرا الملف…"))}</div>`;
    try{
      if(st.kind==="pdf")await scanPdf();
      else await scanImage();
    }catch(e){
      work.innerHTML=`<div class="rd-note warn">${E(e.message)}</div>`;
      prog.textContent="";
    }
  }

  /* ---------------- pdf ---------------- */
  async function scanPdf(){
    const [PDFLib,pdfjsLib]=await Promise.all([LIB(),JS()]);
    st.PDFLib=PDFLib;st.pdfjsLib=pdfjsLib;
    st.pdf=await pdfjsLib.getDocument({data:st.bytes.slice(0),isEvalSupported:false}).promise;
    const render=async(page,scale)=>{
      const vp=page.getViewport({scale});
      const cv=document.createElement("canvas");
      cv.width=Math.ceil(vp.width);cv.height=Math.ceil(vp.height);
      const c=cv.getContext("2d",{willReadFrequently:true});
      c.fillStyle="#fff";c.fillRect(0,0,cv.width,cv.height);
      await page.render({canvasContext:c,viewport:vp}).promise;
      return cv;
    };
    st.render=render;
    const res=await RD.analyzePdf({bytes:st.bytes,PDFLib,pdfjsLib,render,
      onProgress:(p,n)=>{const s=$("#scan",work);if(s)s.textContent=T("Checking page "+p+" of "+n,"بفحص صفحة "+p+" من "+n)}});
    st.pages=res.pages;
    st.findings=res.findings;
    prog.textContent="";
    /* what starts ticked: everything that is a real leak */
    st.findings.forEach(f=>{if(f.severity==="high"&&f.rect)st.checked.add(f.id)});
    paint();
  }

  /* ---------------- image ---------------- */
  async function scanImage(){
    const img=new Image();
    const url=URL.createObjectURL(new Blob([st.bytes]));
    await new Promise((ok,no)=>{img.onload=ok;img.onerror=()=>no(Error(T("This picture could not be opened.","الصورة دي مش بتتفتح.")));img.src=url});
    const cv=document.createElement("canvas");
    cv.width=img.naturalWidth;cv.height=img.naturalHeight;
    cv.getContext("2d").drawImage(img,0,0);
    st.imgCanvas=cv;st.imgUrl=url;
    const res=await RD.analyzeImage({bytes:st.bytes,canvas:cv});
    st.pages=res.pages;st.findings=res.findings;
    prog.textContent="";
    st.findings.forEach(f=>{if(f.severity==="high"&&f.rect)st.checked.add(f.id)});
    paint();
  }

  /* ---------------- the page ---------------- */
  function paint(){
    const high=st.findings.filter(f=>f.severity==="high").length;
    const med=st.findings.filter(f=>f.severity==="medium").length;
    const low=st.findings.length-high-med;
    work.innerHTML=`
      <div class="rd">
        <div class="rd-bar">
          <div class="rd-file"><b title="${E(st.name)}">${E(st.name)}</b><span>${kb(st.bytes.length)}${st.kind==="pdf"?" · "+st.pages.length+" "+E(T("page(s)","صفحة")):""}</span></div>
          <div class="rd-sum">
            ${high?`<span class="rd-chip high">${high} ${E(T("need fixing","محتاج تنقيح"))}</span>`:""}
            ${med?`<span class="rd-chip medium">${med} ${E(T("worth a look","يستحق نظرة"))}</span>`:""}
            ${low?`<span class="rd-chip low">${low} ${E(T("notes","ملاحظات"))}</span>`:""}
            ${st.findings.length?`<span class="rd-chip ${st.findings.length?"":"ok"}">${st.findings.length} ${E(T("in total","الإجمالي"))}</span>`:`<span class="rd-chip ok">${E(T("nothing found","مفيش حاجة ظاهرة"))}</span>`}
          </div>
        </div>
        <div class="rd-body">
          <div class="rd-view">
            <div class="rd-stage" id="stage2"><canvas id="cv"></canvas><div class="rd-layer" id="layer"></div></div>
            <div class="rd-pager">
              <button type="button" id="prev">${E(T("Previous","السابق"))}</button>
              <span id="pnum"></span>
              <button type="button" id="next">${E(T("Next","التالي"))}</button>
            </div>
            <p class="rd-prog">${E(T("Drag on the page to add a box of your own.","اسحب على الصفحة تضيف مربع من عندك."))}</p>
          </div>
          <div class="rd-list" id="list"></div>
        </div>
        <div class="rd-actions">
          <button type="button" id="all">${E(T("Select all","علّم الكل"))}</button>
          <button type="button" id="none">${E(T("Select none","شيل الكل"))}</button>
          <button type="button" class="primary" id="go">${E(T("Remove and download","امسح ونزّل"))}</button>
          <span class="rd-prog" id="msg"></span>
        </div>
        <div id="out"></div>
        <div class="rd-note" id="limits"></div>
      </div>`;
    $("#limits",work).innerHTML=limitsText();
    $("#all",work).onclick=()=>{st.findings.forEach(f=>{if(f.rect)st.checked.add(f.id)});st.manual.forEach(m=>m.on=true);paint()};
    $("#none",work).onclick=()=>{st.checked.clear();st.manual.forEach(m=>m.on=false);paint()};
    $("#prev",work).onclick=()=>{if(st.page>1){st.page--;drawPage()}};
    $("#next",work).onclick=()=>{if(st.page<st.pages.length){st.page++;drawPage()}};
    $("#go",work).onclick=run;
    drawPage();
    drawList();
  }

  function limitsText(){
    const img=st.kind==="image";
    return (img?`<b>${E(T("A picture has no text layer","الصورة ملهاش طبقة نص"))}</b><br>`+
      E(T("So the personal data inside it is not read automatically: this tool reads what the camera and the editor wrote into the file, and checks whether the boxes on the picture really hide what is under them. Draw a box over anything you want covered.",
        "فالبيانات الشخصية اللي جواها مش بتتقري تلقائيًا: الأداة بتقرا اللي الكاميرا أو برنامج التعديل كتبه في الملف، وبتتأكد إن المربعات اللي على الصورة بتخفي اللي تحتها فعلًا. ارسم مربع فوق أي حاجة عايز تغطيها."))+"<br><br>":"")+
    `<b>${E(T("What this does and does not promise","الأداة دي بتوعد بإيه ومبتوعدش بإيه"))}</b><br>`+
    E(T("It edits the file itself: the marked text is cut out of the page content, not covered with a layer. The result is checked again after saving, and if any marked text survives the check the page is drawn as a picture instead, so nothing readable is left.",
      "الأداة بتعدّل الملف نفسه: النص المعلَّم بيتشال من محتوى الصفحة، مش بيتغطى بطبقة. وبعد الحفظ بنعيد فحص الملف، ولو أي نص معلَّم فضل موجود بنحوّل الصفحة لصورة، فمفيش حاجة مقروءة تفضل."))+"<br>"+
    E(T("A picture that was screenshotted after a bad redaction cannot be repaired: the pixels under the box are already gone from that copy. The tool can only stop the leak in the file you have.",
      "الصورة اللي اتاخد لها سكرين شوت بعد تنقيح غلط مش بتترجع: البكسلات اللي تحت المربع مش موجودة في النسخة دي أصلاً. الأداة بتوقف التسريب في الملف اللي معاك بس."))+"<br>"+
    E(T("Text inside a form field or an embedded object that cannot be edited is listed, not silently removed. Read the report before you send the file on.",
      "النص اللي جوه حقل نموذج أو كائن مدمج ومش قابل للتعديل بيتكتب في التقرير، مش بيتشال في السر. اقرا التقرير قبل ما تبعت الملف."));
  }

  function drawPage(){
    const pg=st.pages[st.page-1];
    if(!pg)return;
    const cv=$("#cv",work);
    const wrap=$("#stage2",work);
    const maxW=Math.min(wrap.parentElement.clientWidth-24,760);
    const scale=Math.max(0.4,Math.min(2.2,maxW/pg.w));
    st.scale=scale;
    cv.width=Math.round(pg.w*scale);cv.height=Math.round(pg.h*scale);
    const ctx=cv.getContext("2d",{willReadFrequently:true});
    ctx.fillStyle="#fff";ctx.fillRect(0,0,cv.width,cv.height);
    if(st.kind==="pdf"){
      (async()=>{
        try{
          if(st.renderTask){try{st.renderTask.cancel()}catch(e){}}
          const page=await st.pdf.getPage(st.page);
          const vp=page.getViewport({scale});
          st.renderTask=page.render({canvasContext:ctx,viewport:vp});
          await st.renderTask.promise;
        }catch(e){}
        drawLayer();
      })();
    }else{
      ctx.drawImage(st.imgCanvas,0,0,cv.width,cv.height);
      drawLayer();
    }
    $("#pnum",work).textContent=st.pages.length>1?T("Page "+st.page+" of "+st.pages.length,"صفحة "+st.page+" من "+st.pages.length):"";
    $("#prev",work).disabled=st.page<=1;
    $("#next",work).disabled=st.page>=st.pages.length;
  }

  /* page space (y up) -> canvas pixels (y down) */
  /* a pdf rect is in page space with y up; a picture rect is already in pixels with y down */
  const toCss=r=>st.kind==="pdf"
    ? {left:r.x*st.scale,top:(st.pages[st.page-1].h-r.y-r.h)*st.scale,w:r.w*st.scale,h:r.h*st.scale}
    : {left:r.x*st.scale,top:r.y*st.scale,w:r.w*st.scale,h:r.h*st.scale};

  function drawLayer(){
    const layer=$("#layer",work);
    layer.innerHTML="";
    const pg=st.pages[st.page-1];
    layer.style.width=Math.round(pg.w*st.scale)+"px";
    layer.style.height=Math.round(pg.h*st.scale)+"px";
    for(const f of st.findings){
      if(f.page!==st.page||!f.rect)continue;
      const c=toCss(f.rect);
      const d=document.createElement("div");
      d.className="rd-box "+(f.severity==="high"?"":"medium")+(st.checked.has(f.id)?"":" off");
      d.style.cssText=`left:${c.left}px;top:${c.top}px;width:${Math.max(4,c.w)}px;height:${Math.max(4,c.h)}px`;
      d.title=f.label[AR()?1:0];
      d.dataset.id=f.id;
      d.onclick=ev=>{ev.stopPropagation();toggle(f.id)};
      layer.append(d);
    }
    st.manual.filter(m=>m.page===st.page).forEach(m=>{
      const c=toCss(m.rect);
      const d=document.createElement("div");
      d.className="rd-box manual"+(m.on?"":" off");
      d.style.cssText=`left:${c.left}px;top:${c.top}px;width:${Math.max(4,c.w)}px;height:${Math.max(4,c.h)}px`;
      layer.append(d);
    });
  }

  function toggle(id){
    if(st.checked.has(id))st.checked.delete(id);else st.checked.add(id);
    drawLayer();drawList();
  }

  function drawList(){
    const list=$("#list",work);
    if(!st.findings.length){
      list.innerHTML=`<div class="rd-empty">${E(T("Nothing to flag in this file. It is still worth checking the pages you care about by eye.","مفيش حاجة اتلقت في الملف ده. برضه يستحق تبص على الصفحات المهمة بعينك."))}</div>`;
    }else{
      const shown=st.findings.slice(0,200);
      list.innerHTML=shown.map(f=>{
        const on=st.checked.has(f.id);
        return `<label class="rd-item ${on?"checked":""}" data-id="${f.id}">
          <input type="checkbox" ${on?"checked":""} ${f.rect?"":"disabled"}>
          <span><span class="t">${E(f.label[AR()?1:0])}</span>
          ${f.text?`<span class="s">${E(String(f.text).slice(0,160))}</span>`:""}</span>
          <span class="p">${f.page?E(T("page ","ص "))+f.page:E(T("file","الملف"))}</span>
        </label>`;
      }).join("")+(st.findings.length>shown.length?`<div class="rd-empty">${E(T("and "+(st.findings.length-shown.length)+" more in the file","و"+(st.findings.length-shown.length)+" كمان في الملف"))}</div>`:"");
      list.querySelectorAll(".rd-item").forEach(row=>{
        const id=row.dataset.id;
        const f=st.findings.find(x=>x.id===id);
        row.addEventListener("click",ev=>{
          if(ev.target.tagName==="INPUT"){ev.preventDefault();toggle(id);return}
          if(f.rect){st.page=f.page;drawPage();drawList();flash(id)}
        });
      });
    }
    /* manual boxes get their own small list so they can be removed */
    if(st.manual.length){
      const box=document.createElement("div");
      box.innerHTML=st.manual.map((m,i)=>`<div class="rd-item checked" data-m="${i}">
        <input type="checkbox" ${m.on?"checked":""}>
        <span><span class="t">${E(T("Box you drew","مربع رسمته"))} ${i+1}</span><span class="s">${E(T("page ","ص "))+m.page}</span></span>
        <span class="p">${E(T("remove","امسح"))}</span></div>`).join("");
      box.querySelectorAll(".rd-item").forEach(r=>{
        const i=+r.dataset.m;
        r.onclick=ev=>{
          if(ev.target.tagName==="INPUT"){st.manual[i].on=!st.manual[i].on}
          else{st.manual.splice(i,1)}
          drawLayer();drawList();
        };
      });
      list.append(box);
    }
  }

  function flash(id){
    const d=$(`.rd-box[data-id="${id}"]`,work);
    if(d){d.classList.add("flash");setTimeout(()=>d.classList.remove("flash"),2100)}
  }

  /* drawing your own boxes */
  (()=>{
    let drag=null;
    work.addEventListener("pointerdown",ev=>{
      const cv=$("#cv",work);
      if(!cv||ev.target!==cv)return;
      const r=cv.getBoundingClientRect();
      drag={x0:ev.clientX-r.left,y0:ev.clientY-r.top,x1:ev.clientX-r.left,y1:ev.clientY-r.top};
      cv.setPointerCapture(ev.pointerId);
    });
    work.addEventListener("pointermove",ev=>{
      if(!drag)return;
      const cv=$("#cv",work),r=cv.getBoundingClientRect();
      drag.x1=ev.clientX-r.left;drag.y1=ev.clientY-r.top;
    });
    work.addEventListener("pointerup",()=>{
      if(!drag)return;
      const d=drag;drag=null;
      const w=Math.abs(d.x1-d.x0)/st.scale,h=Math.abs(d.y1-d.y0)/st.scale;
      if(w<4||h<4)return;
      const pg=st.pages[st.page-1];
      const x=Math.min(d.x0,d.x1)/st.scale;
      const yTop=Math.min(d.y0,d.y1)/st.scale;
      st.manual.push({page:st.page,on:true,rect:{x,y:pg.h-yTop-h,w,h}});
      drawLayer();drawList();
    });
  })();

  /* ---------------- the redaction run ---------------- */
  async function run(){
    const msg=$("#msg",work);
    const picked=st.findings.filter(f=>f.rect&&st.checked.has(f.id));
    const manual=st.manual.filter(m=>m.on);
    if(!picked.length&&!manual.length){msg.textContent=T("Tick at least one item first.","علّم على حاجة الأول.");return}
    const btn=$("#go",work);btn.disabled=true;
    msg.textContent=T("Working…","بشتغل…");
    try{
      if(st.kind==="pdf")await runPdf(picked,manual);
      else await runImage(picked,manual);
    }catch(e){
      msg.textContent=e.message||String(e);
    }finally{btn.disabled=false}
  }

  async function runPdf(picked,manual){
    const plan=picked.map(f=>({page:f.page,rect:f.rect,noBox:!!f.noBox,text:f.text,kind:f.kind}))
      .concat(manual.map(m=>({page:m.page,rect:m.rect,kind:"manual"})));
    const out=await RD.redactPdf({bytes:st.bytes,PDFLib:st.PDFLib,pdfjsLib:st.pdfjsLib,render:st.render,plan});
    let bytes=out.bytes,usedFlatten=[];
    let left=await RD.verifyPdf({bytes,pdfjsLib:st.pdfjsLib,plan});
    if(left.length){
      const pages=[...new Set(left.map(l=>l.page))];
      bytes=await RD.flattenPages({bytes,PDFLib:st.PDFLib,pdfjsLib:st.pdfjsLib,render:st.render,pages});
      usedFlatten=pages;
      left=await RD.verifyPdf({bytes,pdfjsLib:st.pdfjsLib,plan});
    }
    const name=st.name.replace(/\.[^.]+$/,"")+"-redacted.pdf";
    showOut({bytes,name,mime:"application/pdf",report:out.report,left,usedFlatten,plan,picked,manual});
  }

  async function runImage(picked,manual){
    const cv=document.createElement("canvas");
    cv.width=st.imgCanvas.width;cv.height=st.imgCanvas.height;
    const c=cv.getContext("2d");
    c.drawImage(st.imgCanvas,0,0);
    const boxes=picked.map(f=>f.rect).concat(manual.map(m=>m.rect));
    c.fillStyle="#000";
    for(const b of boxes)c.fillRect(b.x,b.y,b.w,b.h);
    /* a fresh file: no camera data, no comment chunks */
    const blob=await new Promise(r=>cv.toBlob(r,"image/png"));
    const bytes=new Uint8Array(await blob.arrayBuffer());
    const name=st.name.replace(/\.[^.]+$/,"")+"-redacted.png";
    const metaLeft=RD.exifFields(bytes).length;
    showOut({bytes,name,mime:"image/png",report:{boxesDrawn:boxes.length,metaCleared:1},left:[],usedFlatten:[],plan:boxes.map(b=>({page:1,rect:b})),picked,manual,image:true,metaLeft});
  }

  function showOut(o){
    const msg=$("#msg",work);msg.textContent="";
    const url=URL.createObjectURL(new Blob([o.bytes],{type:o.mime}));
    const report=buildReport(o);
    const out=$("#out",work);
    out.innerHTML=`<div class="rd-out">
      <a id="dl" href="${url}" download="${E(o.name)}">${E(T("Download ","نزّل "))}${E(o.name)} (${kb(o.bytes.length)})</a>
      <div class="rd-sum">
        <span class="rd-chip ok">${o.left.length?E(T("check the report","شوف التقرير")):E(T("checked: nothing left","اتأكدنا: مفيش حاجة فضلت"))}</span>
        ${o.usedFlatten.length?`<span class="rd-chip medium">${E(T("pages drawn as pictures: ","صفحات اتحولت لصور: "))}${o.usedFlatten.join(", ")}</span>`:""}
        ${o.picked?`<span class="rd-chip">${o.picked.length+o.manual.length} ${E(T("items removed","بند اتشال"))}</span>`:""}
      </div>
      <ul>${report.lines.map(l=>`<li>${E(l)}</li>`).join("")}</ul>
      <div class="rd-bar2">
        <a id="rep" href="${URL.createObjectURL(new Blob([report.text],{type:"text/plain;charset=utf-8"}))}" download="${E(st.name.replace(/\.[^.]+$/,""))}-report.txt">${E(T("Download the report","نزّل التقرير"))}</a>
        <button type="button" id="again">${E(T("Check the cleaned copy","افحص النسخة النظيفة"))}</button>
      </div>
    </div>`;
    out.scrollIntoView({behavior:"smooth",block:"nearest"});
    const again=$("#again",out);
    if(again)again.onclick=()=>{prog.textContent=T("Reopening the cleaned file…","بفتح النسخة النظيفة…");startBytes(o.bytes,o.name,o.mime)};
  }

  function buildReport(o){
    const ar=AR();
    const lines=[];
    const add=(en,arT)=>lines.push(ar?arT:en);
    if(o.image){
      add(o.picked.length+o.manual.length+" area(s) painted solid black, saved as a new PNG with no camera or comment data.",
          (o.picked.length+o.manual.length)+" منطقة اترسمت أسود صريح، واتحفظت PNG جديدة بدون بيانات كاميرا أو تعليقات.");
      add("Pixels under a black box cannot be recovered from a picture that was already flattened.",
          "البكسلات اللي تحت المربع الأسود مش بتترجع من صورة مسطّحة أصلاً.");
      return {lines,text:lines.join("\n")};
    }
    const rep=o.report;
    add("Text removed from the page content: "+rep.opsRemoved+" run(s) in "+rep.streamsEdited+" stream(s).",
        "نص اتشال من محتوى الصفحة: "+rep.opsRemoved+" مقطع في "+rep.streamsEdited+" ستريم.");
    if(rep.boxesDrawn)add("Black boxes drawn where the text was: "+rep.boxesDrawn+".","مربعات سودة اترسمت مكان النص: "+rep.boxesDrawn+".");
    if(rep.metaCleared)add("Metadata fields cleared: "+rep.metaCleared+".","حقول بيانات الملف اللي اتمسحت: "+rep.metaCleared+".");
    if(rep.comments)add("Comments and notes deleted: "+rep.comments+".","تعليقات وملاحظات اتمسحت: "+rep.comments+".");
    if(rep.attachments)add("Embedded files removed: "+rep.attachments+".","ملفات مدمجة اتشالت: "+rep.attachments+".");
    if(o.usedFlatten.length)add("Pages "+o.usedFlatten.join(", ")+" were drawn as pictures because text survived the first pass.",
        "صفحات "+o.usedFlatten.join("، ")+" اتحولت لصور لأن نص فضل بعد المحاولة الأولى.");
    add(o.left.length?"Still readable after saving: "+o.left.length+" run(s). Do not share this file.":"Checked again after saving: no marked text is left in the file.",
        o.left.length?"لسه مقروء بعد الحفظ: "+o.left.length+" مقطع. متشاركش الملف ده.":"اتفحص تاني بعد الحفظ: مفيش نص معلَّم فضل في الملف.");
    const counts={};
    for(const f of o.picked)counts[f.kind]=(counts[f.kind]||0)+1;
    const names={covered:["text under a cover","نص تحت تغطية"],invisible:["invisible text","نص غير مرئي"],offpage:["text outside the page","نص بره الصفحة"],
      micro:["tiny text","نص صغير"],pii:["personal data","بيانات شخصية"],annotation:["comment","تعليق"],metadata:["metadata","بيانات ملف"],
      "hidden-layer":["hidden layer","طبقة مخفية"],"hidden-text":["text in a hidden layer","نص في طبقة مخفية"],formfield:["form field","حقل نموذج"],
      attachment:["embedded file","ملف مدمج"],script:["script","سكربت"]};
    for(const k of Object.keys(counts))add(names[k]?names[k][ar?1:0]+": "+counts[k]:k+": "+counts[k],(names[k]?names[k][1]:k)+": "+counts[k]);
    if(o.manual.length)add("Boxes you drew: "+o.manual.length+".","مربعات رسمتها: "+o.manual.length+".");
    return {lines,text:lines.join("\n")};
  }
};
})();
