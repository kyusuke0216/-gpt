import {useRef,useState,useEffect} from 'react'
import {Check,Mic} from 'lucide-react'
import {enroll,similarity} from './speakers.mjs'

export default function VoiceSetup({onStart}){
  const [profiles,setProfiles]=useState([null,null])
  const [recording,record]=useState(null)
  const [progress,setProgress]=useState(0)
  const [error,warn]=useState('')
  const pending=useRef(null)
  useEffect(()=>()=>pending.current?.abort(),[])
  async function capture(index){
    const controller=new AbortController()
    pending.current=controller
    record(index)
    setProgress(0)
    warn('')
    const next=[...profiles]
    next[index]=null
    setProfiles(next)
    try{
      const vector=await enroll(controller.signal,setProgress)
      if(controller.signal.aborted)return
      if(next[1-index]&&similarity(vector,next[1-index])>0.65){
        warn('2人の声を区別できませんでした。一人ずつ、静かな場所で取り直してください。')
        return
      }
      const updated=[...next]
      updated[index]=vector
      setProfiles(updated)
    }catch(e){
      if(!controller.signal.aborted)warn(e.name==='NotAllowedError'?'マイクを許可してください。':e.message)
    }finally{
      if(!controller.signal.aborted)record(null)
    }
  }
  return <>
    <p>2人とも同じマイクを使います。一人ずつボタンを押し、普段の声で4秒間話してください。</p>
    <p className="script">「こんにちは。本日はお時間をいただき、ありがとうございます。」</p>
    {['自分','相手'].map((name,index)=>
      <button key={name} className="border" disabled={recording!==null} onClick={()=>capture(index)}>
        {profiles[index]?<Check/>:<Mic/>}{name}の声を{recording===index?(progress===1?'照合中…':'録音中 '+Math.ceil(4-progress*4)+'秒'):profiles[index]?'再登録':'登録'}
      </button>)}
    {error&&<p role="alert">{error}</p>}
    <p>短い音声をこのアプリのサーバーで照合します。音声ファイルは保存せず、声の特徴はこのセッションだけで使います。発言の話者名から判定を訂正できます。</p>
    <button className="solid" disabled={!profiles.every(Boolean)||recording!==null} onClick={()=>onStart(profiles)}>話者分離を開始</button>
  </>
}
