'use client'
import {useState,useEffect,useRef} from 'react'
import {Volume2,VolumeX,AudioLines,History,Settings,BriefcaseBusiness,ChevronDown,Pencil,Pause,Play,Square,MessagesSquare,UserRound,SendHorizontal,Sparkles,Copy,RefreshCw,Lightbulb,HeartHandshake,Target,Search,Globe,Plus,X,Check,Mic,MicOff,GraduationCap,ArrowUp,MessageCircle,Clock3} from 'lucide-react'
import {appendReply,appendAnalysis} from './replies.mjs'
import VoiceSetup from './VoiceSetup'
import {isQuestion, mergeTurn} from './speakers.mjs'
import {samples,demo} from './data'
import {microphone,post} from './realtime'

const duration=s=>[Math.floor(s/3600),Math.floor(s/60)%60,s%60].map(n=>String(n).padStart(2,'0')).join(':')
const icons=[HeartHandshake,Search,Target]
function Wave(){
 return <svg className="wave" viewBox="0 0 340 90" preserveAspectRatio="none" aria-hidden="true">{Array.from({length:20},(_,i)=><path key={i} d={`M0 ${75+i*2} C120 ${100-i*4},150 ${-43+i*6},235 ${42+i*2} S330 ${54-i*3},370 ${-24+i}`} fill="none" stroke="currentColor" strokeWidth=".7"/>)}</svg>
}
function Transcript({messages,partial,correct,plain=false}){
 const ref=useRef()
 useEffect(()=>{ref.current.scrollTop=ref.current.scrollHeight},[messages,partial])
 return <div className="messages" ref={ref}>
 {!messages.length&&!partial&&<p className="empty">会話が始まると、ここに文字起こしが表示されます。</p>}
 {messages.map(({text,me,time},i)=><div key={i} className={'row '+(me?'mine':'')}>
 {!plain&&<span className="avatar">{me===null?<Mic/>:<UserRound/>}</span>}
 <div className="say"><div className="meta">{plain?null:messages[i].segment!==undefined&&correct?
 <select className="roleSelect" aria-label={'発言'+(i+1)+'の話者'} value={me===null?'unknown':me?'self':'other'} onChange={e=>correct(i,e.target.value)}>
 <option value="unknown">不明</option><option value="self">自分</option><option value="other">相手</option>
 </select>:me===null?(messages[i].segment!==undefined?'不明':'音声'):me?'自分':'相手'} <small>{time}</small></div><div className="bubble">{text}</div></div>
 </div>)}{partial&&<div className="row"><span className="avatar"><Mic/></span><div className="say"><div className="meta">認識中</div><div className="bubble">{partial}</div></div></div>}</div>
}

function ReplyHistory({items}){
 if(!items.length)return null
 return <div className="replyLog">
 <h2><History/>アドバイス履歴 <small>{items.length}件</small></h2>
 <ol>{items.map(item=><li key={item.id}><time>{item.time}　{item.periodic?'GPT-6.2':'GPT-Live'}</time><p>{item.text}</p>
 {item.reason&&<div className="tipReason">{item.reason}</div>}</li>)}</ol>
 </div>
}

function Archive({session}){
 const [adviceView,choose]=useState(Boolean(session.replies?.length))
 return <>
 {session.replies?.length>0&&<div className="archiveTabs">
 <button aria-pressed={adviceView} onClick={()=>choose(true)}>{session.mode==='面接'?'面接の助言':'GPT-Live の助言'}</button>
 <button aria-pressed={!adviceView} onClick={()=>choose(false)}>会話履歴</button></div>}
 {adviceView?<ReplyHistory items={session.replies}/>:<Transcript messages={session.messages} plain={session.mode==='面接'}/>}
 </>
}

export default function Page(){
 const [session,set]=useState(()=>demo('営業'))
 const {title,mode,messages,seconds,advice,live}=session
 const interview=mode==='面接'
 const [draftMode,chooseMode]=useState(mode)
 const replies=session.replies||[]
 const latestReply=replies.find(item=>!item.periodic)
 const latestTip=replies.find(item=>item.periodic)
 const previous=replies.filter(item=>item!==latestReply&&item!==latestTip)
 const [analysisState,analysisStatus]=useState('5秒ごとに分析')
 const [setup,prepare]=useState(null)
 const [talker,detect]=useState(null)
 const lastQuestion=useRef(null)
 const speaking=useRef(null)
 const [sound,setSound]=useState(false)
 const isLiveAPI=live&&session.voiceApi==='live'
 const [phase,setPhase]=useState('接続中…'),[partial,setPartial]=useState('')
 const [paused,pause]=useState(false),[ended,end]=useState(false),[muted,mute]=useState(false)
 const [modal,show]=useState(''),[tab,select]=useState('advice'),[input,type]=useState(''),[me,speaker]=useState(true)
 const [status,configure]=useState(null),[busy,loading]=useState(''),[error,warn]=useState('')
 const [query,ask]=useState(''),[result,answer]=useState(null),[copied,copy]=useState(false)
 const [history,save]=useState([]),[mobile,switchTo]=useState(false)
 const mic=useRef(null),latest=useRef(session),serial=useRef(0),timer=useRef(null)
 latest.current=session
 function openSetup(label){
   chooseMode(mode)
   show(label)
 }
 const update=delta=>set(s=>({...s,...delta}))
 useEffect(()=>{
   fetch('/api/status').then(r=>r.json()).then(configure).catch(()=>configure({ready:false}))
   return ()=>mic.current?.close()
 },[])
 useEffect(()=>{
   mic.current?.enable(!paused&&!muted,paused)
   if(paused||ended)return
   const tick=setInterval(()=>set(s=>({...s,seconds:s.seconds+1})),1000)
   return ()=>clearInterval(tick)
 },[paused,ended,muted])
 useEffect(()=>{
   const esc=e=>{if(e.key==='Escape')show('')}
   window.addEventListener('keydown',esc)
   return ()=>window.removeEventListener('keydown',esc)
 },[])
 const last=messages.at(-1)
 const question=session.paired&&last?.segment!==undefined&&last.me===false&&isQuestion(last.text)
 useEffect(()=>{
   if(!question||paused||muted||ended||talker===true)return
   const key=last.inputId+':'+last.segment
   if(lastQuestion.current===key)return
   const task=setTimeout(()=>{
     lastQuestion.current=key
     mic.current?.prioritize()
     run('advice','相手の質問に直接答える回答候補を最優先してください。質問：'+last.text,true)
   },450)
   return ()=>clearTimeout(task)
 },[last,question,paused,muted,ended,talker])
 function changeTalker(role){
   speaking.current=role
   detect(role)
 }
 function correct(index,value){
   const me=value==='unknown'?null:value==='self'
   set(s=>({...s,messages:s.messages.map((m,i)=>i===index?{...m,me,corrected:true}:m)}))
 }
 function segments(id,parts){
   const time=new Date().toLocaleTimeString('ja-JP',{hour:'2-digit',minute:'2-digit'})
   set(s=>({...s,messages:mergeTurn(s.messages,id,parts,time)}))
 }
 function add(text,me){
   const time=new Date().toLocaleTimeString('ja-JP',{hour:'2-digit',minute:'2-digit'})
   set(s=>({...s,messages:[...s.messages,{text,me,time}]}))
 }
 function liveInput(text,id){
   set(s=>{
     const last=s.messages.at(-1)
     const messages=last?.inputId===id
       ? [...s.messages.slice(0,-1),{...last,text}]
       : [...s.messages,{inputId:id,me:null,text,time:new Date().toLocaleTimeString('ja-JP',{hour:'2-digit',minute:'2-digit'})}]
     return {...s,messages}
   })
 }
 function liveOutput(delta,fresh){
   const time=new Date().toLocaleTimeString('ja-JP',{hour:'2-digit',minute:'2-digit',second:'2-digit'})
   set(s=>({...s,replies:appendReply(s.replies,delta,fresh,time)}))
 }
 function analysisResult(result){
   const time=new Date().toLocaleTimeString('ja-JP',{hour:'2-digit',minute:'2-digit',second:'2-digit'})
   set(s=>({...s,replies:appendAnalysis(s.replies,result,time,s.advice?.line)}))
 }
 function recentQuestions(){
   const s=latest.current
   return [s.advice?.line,...(s.replies||[]).slice(0,9).map(item=>item.text)]
     .filter(Boolean).map(text=>text.slice(0,300))
 }
 function toggleSound(){
   mic.current?.setSound(!sound)
   setSound(!sound)
 }
 function stop(){
   serial.current++
   mic.current?.close()
   mic.current=null
   loading('')
   if(!ended && (messages.length||replies.length))save(h=>[session,...h])
 }
 function start(m,real=false,name='',profiles=null){
   stop()
   if(m==='面接')profiles=null
   const fresh=demo(m)
   if(name)fresh.title=name
   setPhase('接続中…');setPartial('')
   changeTalker(null);lastQuestion.current=null;setSound(false);analysisStatus('5秒ごとに分析')
   if(real)Object.assign(fresh,{paired:!!profiles,voiceApi:status?.voiceApi,title:name||m+'セッション',live:true,messages:[],seconds:0,advice:null})
   set(fresh);show('');end(false);pause(false);mute(false);warn('');type('');ask('');answer(null);select('advice');switchTo(false)
   if(real)mic.current=microphone(m,t=>add(t,null),(tool,q)=>run(tool,q,true),msg=>{
     warn(msg);mic.current?.close();mic.current=null;setPhase('接続中…');setPartial('');pause(true)
   },(label,text)=>{setPhase(label);setPartial(text)},warn,{
     analysis:{recent:recentQuestions,onResult:analysisResult,onState:analysisStatus},
     profiles,onSegments:profiles?segments:null,onSpeaker:changeTalker,
     voiceApi:fresh.voiceApi,onInput:liveInput,onOutput:liveOutput
   })
 }
 async function run(tool,q='',automatic=false){
   if(automatic&&speaking.current===true)return
   const id=++serial.current
   const s=latest.current
   if(!automatic||tool==='search')select(tool)
   loading(tool)
   try{
     let data
     if(s.live){
       const context=s.messages.map(m=>s.mode==='面接'?m.text:(m.me===null?'話者不明':m.me?'自分':'相手')+'：'+m.text).join('\n').slice(-16000)
       data=await post('tools/'+tool,{query:q.slice(0,5000),context,mode:s.mode})
     }else{
       await new Promise(resolve=>setTimeout(resolve,350))
       if(tool==='search'){
         const hits=s.messages.filter(m=>m.text.includes(q))
         data={output:hits.map(m=>m.time+'　'+m.text).join('\n\n')||'一致する発言がありません。',sources:{}}
       }else{
         const sample=samples[s.mode]
         const line=q.startsWith('相手：')&&s.mode==='営業'?'「'+q.slice(3,33)+'」について、もう少し具体的にお聞かせいただけますか？':s.advice.line===sample.line?sample.alt:sample.line
         data={...s.advice,line}
       }
     }
     if(automatic&&speaking.current===true)return
     if(serial.current===id){
       if(tool==='advice')update({advice:data})
       else{ask(q);answer(data)}
     }
     return data
   }catch(e){if(serial.current===id)warn(e.message);return {error:'取得失敗'}}
   finally{if(serial.current===id)loading('')}
 }
 function submit(e){
   e.preventDefault()
   if(!input.trim())return
   add(input.trim(),interview?null:me)
   run('advice',interview?input.trim():(me?'自分':'相手')+'：'+input.trim())
   type('')
 }
 async function duplicate(text){
   try{await navigator.clipboard.writeText(text);copy(true);clearTimeout(timer.current);timer.current=setTimeout(()=>copy(false),1800)}
   catch{warn('コピーできませんでした。文章を選択してコピーしてください。')}
 }
 const providerName={azure:'Azure OpenAI',openai:'OpenAI'}[status?.provider]||'接続先未設定'
 const ModeIcon=mode==='営業'?BriefcaseBusiness:GraduationCap
 return <>
 <header><div className="bar">
 <div className="brand"><span><AudioLines size={25} strokeWidth={2.6}/></span>TalkPilot</div>
 <nav><button className="active" onClick={()=>{show('');switchTo(false)}}><AudioLines/>セッション</button>
 <button onClick={()=>show('セッション履歴')}><History/>履歴</button></nav>
 <div className="right"><button className="new" onClick={()=>openSetup('新規セッション')}><Plus/>新規セッション</button>
 <button title="設定" onClick={()=>show('設定')}><Settings size={21}/></button>
 <button className="profile" title="プロフィール" onClick={()=>show('プロフィール')}>YT</button></div>
 </div></header>
 <main>
 <div className="toolbar"><div className="title">
 <button className="mode" onClick={()=>openSetup('モードを選択')}><ModeIcon/>{mode}<ChevronDown size={14}/></button>
 <h1>{title}</h1><button title="タイトルを編集" onClick={()=>show('タイトルを編集')}><Pencil size={16}/></button></div>
 <div className="controls">
 <button className="demo" onClick={()=>show('設定')}>{live?(isLiveAPI?'GPT-Live':'マイク入力'):'デモモード'}</button>
 <span className={'timer '+(paused||ended?'idle':'')}><i/>{duration(seconds)}</span>
 {ended?<button className="solid" onClick={()=>openSetup('新規セッション')}>新規セッション</button>:<>
 <button className="border" disabled={live&&paused&&!mic.current} onClick={()=>pause(!paused)}>{paused?<Play/>:<Pause/>}{paused?'再開':'一時停止'}</button>
 <button className="finish" onClick={()=>show('セッションを終了')}><Square size={13} fill="currentColor"/>終了</button></>}
 </div></div>
 <div className="mobile"><button className={!mobile?'chosen':''} onClick={()=>switchTo(false)}>会話履歴</button><button className={mobile?'chosen':''} onClick={()=>switchTo(true)}>AIサポート</button></div>
 {error&&<div role="alert">{error}<button onClick={()=>warn('')}><X/></button></div>}
 <div className={'panels '+(mobile?'support':'')}>
 <section className="chat">
 <div className="head"><h2><MessagesSquare/>{interview?'文字起こし':'会話履歴'}</h2>
 <div className={'listening '+(paused||ended||muted?'idle':'')}><span>{[6,13,21,11,18,25,13,8,17,11,6].map((v,i)=><b key={i} style={{height:v,animationDelay:-i*.22+'s'}}/>)}</span>{ended?'終了済み':paused?'一時停止中':muted?'ミュート中':live?phase:'セッション中'}</div></div>
 {session.paired&&<div className="speakerBar">
 <span>対面・2人</span>{ended?'終了済み':paused||muted?'停止中':talker===true?'自分の発言中 · 提案を保持':talker===false?'相手の発言中':'話者未判定'}
 </div>}
 <Transcript plain={interview} messages={messages} correct={session.paired&&!ended?correct:null} partial={ended?'':partial}/>
 <form className="compose" onSubmit={submit}>
 {live&&<button type="button" title={muted?'ミュート解除':'ミュート'} onClick={()=>mute(!muted)}>{muted?<MicOff/>:<Mic/>}</button>}
 {!interview&&<button className="who" type="button" title="話者を切り替え" onClick={()=>speaker(!me)}>{me?'自分':'相手'}<ChevronDown size={14}/></button>}
 <input aria-label="発言" disabled={paused||ended} value={input} onChange={e=>type(e.target.value)} placeholder="会話を手動で入力..." maxLength={2000}/>
 <button className="send" title="送信" disabled={paused||ended}><SendHorizontal size={19}/></button></form>
 </section>
 <section className="coach">
 <div className="tabs"><button className={tab==='advice'?'chosen':''} onClick={()=>select('advice')}><Sparkles/>{interview?'面接官への助言':'AIアドバイス'}</button>
 <button className={tab==='search'?'chosen':''} onClick={()=>select('search')}><Search/>{live?'Web検索':'会話検索'}</button></div>
 <div className="body" aria-live="polite">
 {tab==='advice'?<>
 {isLiveAPI&&<article className="liveAnswer"><Wave/>
 <div className="lead"><h3><AudioLines/>{interview?'GPT-Live の質問':question?'回答候補':'GPT-Live の応答'}</h3>
 <div className="liveButtons">
 {latestReply&&<button onClick={()=>duplicate(latestReply.text)} title="応答をコピー">{copied?<Check/>:<Copy/>}</button>}
 <button type="button" aria-label="音声出力" aria-pressed={sound} disabled={ended||paused} onClick={toggleSound}>
 {sound?<Volume2/>:<VolumeX/>}音声{sound?'オン':'オフ'}</button>
 </div></div>
 {session.paired&&!ended&&talker===true&&<small>自分の発言中は提案の更新を控えます</small>}
 {latestReply&&<time>{latestReply.time}</time>}
 <p>{latestReply?.text||(interview?'会話の内容に合わせて、次に深掘りする質問を提案します。':'マイクに話しかけると、ここに応答が表示されます。')}</p></article>}
 {isLiveAPI&&interview&&<section className="periodicTip">
 <div className="lead"><h3><Lightbulb/>GPT-6.2 の深掘り質問</h3>
 <span role="status">{ended?'終了済み':paused||muted?'停止中':analysisState}</span></div>
 {latestTip?<><time>{latestTip.time}</time><p>{latestTip.text}</p>
 {latestTip.reason&&<div className="tipReason">{latestTip.reason}</div>}</>
 :<div className="tipReason">会話が続いていても、新しい確認点が見つかるとここに表示します。</div>}
 </section>}
 {(!isLiveAPI||advice||busy==='advice')&&<article><Wave/><div className="lead"><h3><MessageCircle/>{interview?(isLiveAPI?'詳細な質問案':'次の質問'):'次の一言'}</h3>
 {advice&&<button onClick={()=>duplicate(advice.line)} title="コピー">{copied?<Check/>:<Copy/>}{copied?'コピーしました':''}</button>}</div>
 <p>{busy==='advice'?'アドバイスを生成中…':advice?.line||'会話に合わせて次の一言を提案します。'}</p></article>}
 {(!isLiveAPI||advice)&&<h2 className="points"><Lightbulb/>{interview?'面接の確認ポイント':'会話のポイント'}</h2>}
 {isLiveAPI&&!advice&&!busy&&<p className="liveHint">詳しい助言が必要なときは、下のボタンから会話のポイントを確認できます。</p>}
 {advice?.points.map(({title,body},i)=>{const Icon=icons[i];return <div key={i} className={'tip tip'+i}><span><Icon size={20}/></span><div><h3>{title}</h3><p>{body}</p></div></div>})}
 {previous.length>0&&<ReplyHistory items={previous}/>}
 </>:<>
 <form className="search" onSubmit={e=>{e.preventDefault();if(query.trim())run('search',query.trim())}}><input aria-label="検索" value={query} onChange={e=>ask(e.target.value)} placeholder={live?'Webで調べたいことを入力':'会話内のキーワードを入力'}/><button className="send" title="検索"><ArrowUp/></button></form>
 {busy==='search'?<p>検索中…</p>:result?<div className="results">{result.output}{Object.entries(result.sources).map(([url,title])=><a key={url} href={url} target="_blank" rel="noreferrer"><Globe/>{title}</a>)}</div>:<p className="empty">{live?'検索語をWeb検索ツールに送信します。':'デモでは会話履歴を検索できます。Web検索はマイク接続時に利用できます。'}</p>}
 </>}
 </div>
 {tab==='advice'&&<button className="refresh border" disabled={!!busy||!messages.length} onClick={()=>run('advice')}><RefreshCw size={16}/>{isLiveAPI&&!advice?'詳しいアドバイスを取得':'アドバイスを更新'}</button>}
 </section></div>
 </main>
 {modal&&<div className="overlay" onMouseDown={e=>{if(e.target===e.currentTarget)show('')}}><div role="dialog" aria-modal="true" aria-label={modal}>
 <div className="lead"><h2>{modal.startsWith('#')?history[Number(modal.slice(1))].title:modal}</h2><button onClick={()=>show('')} title="閉じる"><X/></button></div>
 {modal==='タイトルを編集'&&<form onSubmit={e=>{e.preventDefault();const title=e.target.elements.title.value.trim();if(title){update({title});show('')}}}><input name="title" autoFocus required maxLength={50} defaultValue={title}/><button className="solid">保存</button></form>}
 {modal==='セッションを終了'&&<><p>会話を停止し、このタブの履歴に保存します。再読み込みで履歴は消去されます。</p><button className="finish" onClick={()=>{stop();end(true);show('')}}>終了する</button></>}
 {modal==='プロフィール'&&<p>YT　ゲストユーザー<br/>会話履歴はこのタブ内のみで保持されます。</p>}
 {modal==='設定'&&<><p>{providerName}　{status?.ready?'設定済み':'未設定'}<br/>音声　{status?.realtime||'—'}<br/>文字起こし　{status?.voiceApi==='live'?'GPT-Live 内蔵':status?.transcribe||'—'}<br/>助言・検索　{status?.model||'—'}</p>
 {status?.error&&<p style={{overflowWrap:'anywhere'}}>{status.error}</p>}
 <p>デモではサンプルの会話と定型の助言を使います。接続先はサーバーの AI_PROVIDER で変更できます。</p><button className="solid" onClick={()=>openSetup('新規セッション')}>新規セッション</button></>}
 {modal==='対面の話者登録'&&<VoiceSetup onStart={profiles=>start(setup.mode,true,setup.title,profiles)}/>}
 {['新規セッション','モードを選択'].includes(modal)&&<form onSubmit={e=>{
   e.preventDefault()
   const mode=e.target.elements.mode.value,title=e.target.elements.name.value.trim()
   const action=e.nativeEvent.submitter?.value
   if(action==='pair'&&mode==='営業'){
     if(live&&!ended){stop();end(true);changeTalker(null)}
     prepare({mode,title});show('対面の話者登録')
   }else start(mode,action==='live',title)
 }}>
 <p>現在の会話を履歴に残し、新しく開始します。</p>
 <select name="mode" value={draftMode} onChange={e=>chooseMode(e.target.value)}><option>営業</option><option value="面接">面接（面接官向け）</option></select>
 {draftMode==='面接'&&<p>話者を区別せずに文字起こしを行い、面接官向けに次の質問や確認点を提案します。</p>}
 <input name="name" placeholder="タイトル（任意）" maxLength={50}/>
 <button className="border" value="demo">デモを開始</button>
 {status?.voiceApi==='live'&&<p>GPT-Live の応答は文字で表示します。音声の再生は初期オフです。再生しない場合も音声が生成され、利用料がかかります。</p>}
 <p>マイク接続では音声と会話を{providerName}に送信します。Web検索に検索語を利用します。参加者の同意を得てください。</p>
 {draftMode==='面接'&&status?.voiceApi==='live'&&<p>GPT-Live に加え、新しい文字起こしを5秒ごとにGPT-6.2で分析します。定期分析には別途API利用料がかかります。</p>}
 {draftMode==='営業'&&status?.voiceApi==='live'&&<>
 <p>対面モードでは、2人の声をアプリのサーバーでも照合します。相手の質問には詳細な助言を自動生成し、追加のAPI料金がかかります。</p>
 <button className="solid" disabled={!status.ready} value="pair"><UserRound/>同意を確認して対面の話者登録へ</button>
 </>}
 <button className="border" disabled={!status?.ready} value="live"><Mic/>{status?.ready?'同意を確認してマイク接続':'マイク接続にはAPI設定が必要です'}</button></form>}
 {modal==='セッション履歴'&&<><p>このタブで終了したセッション（再読み込みで消去）</p>{!history.length&&'履歴はまだありません'}{history.map((s,i)=><button className="border" key={i} onClick={()=>show('#'+i)}><Clock3/>{s.title}　{duration(s.seconds)}</button>)}</>}
 {modal.startsWith('#')&&<Archive session={history[Number(modal.slice(1))]}/>}
 </div></div>}
 </>
}
