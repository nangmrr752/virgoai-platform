import { words } from "../text.mjs";
import { fmtTime } from "./format.js";
import React,{useEffect,useState} from "react";
import { PageIntro, StatBar, count } from "./page.jsx";
import {Monitor,ShieldCheck,RefreshCw,Play,Pause,Hand,OctagonX,Camera,Check,X,HelpCircle,Scale,Send,Globe,MousePointerClick,Keyboard,TerminalSquare,Link2} from "lucide-react";
import "./computer-agent.css";
export function ComputerAgent({api}){
 const [data,setData]=useState(null),[error,warn]=useState(""),
  [note,say]=useState(""),[busy,lock]=useState(false),
  [target,setTarget]=useState({name:"",kind:"vm",os:"",environment:"lab",
   owner:"",account_privilege:"least",executor_kind:"stub",endpoint_host:"",
   egress_allowlist:"",credential_ref:"",image_digest:"",
   signature_status:"unsigned",signer:""}),
  [task,setTask]=useState({target_id:"",goal:"",requirements:"",
   planner_model:"planner",executor_model:"executor",assessor_model:"assessor"});
 async function load(){try{setData(await api("operations/computer-agent"));}
  catch(e){warn(e.message);setData({targets:[],tasks:[],observations:[],
   calls:[],evidence:[],summary:{},controls:[]});}}
 useEffect(()=>{load();},[]);
 async function act(body,msg){lock(true);warn("");say("");
  try{const r=await api("operations/computer-agent",body);
   if(r.targets)setData(r);say(msg);return r;}
  catch(e){warn(e.message);}finally{lock(false);}}
 if(!data)return <p>Loading computer agents…</p>;
 const s=data.summary||{},targets=data.targets||[],tasks=data.tasks||[],
  obs=data.observations||[],calls=data.calls||[],evidence=data.evidence||[];
 const tf=(k,v)=>setTarget({...target,[k]:v});
 const kf=(k,v)=>setTask({...task,[k]:v});
 const latestObs=(taskId,surface)=>obs.find(o=>o.task_id===taskId&&o.surface===surface);
 return <section className="stack computer-agent">
  <PageIntro note="guarded actions · isolated executor only">AI Workspace computer tasks on isolated targets, managed from
   Connect. Planner proposes, deterministic policy decides, assessor
   requires evidence. Credentials stay host-side and never enter the
   sandbox; approvals bind to the exact call + observation; unknown
   outcomes are reconciled, never replayed. Guarded browser/desktop/
   terminal actions dispatch <strong>only to an external isolated
   executor</strong> — the platform host never drives the target itself.
   Bundled computer-executor runs a real isolated Chromium for browser
   tools (proof: live-browser), an isolated Xvnc desktop (live-desktop)
   and fixed terminal profiles with no shell (live-terminal); stub mode
   is explicit and labelled simulated;
   no NVIDIA code is embedded.</PageIntro>
  
  {error&&<p role="alert">{error}</p>}{note&&<p role="status">{note}</p>}
  <StatBar>
   <span className="ca-pill">{count(s.targets||0, "target(s)")} · {s.active||0} active</span>
   <span className="ca-pill">{count(s.tasks||0, "task(s)")} · {s.completed||0} completed</span>
   <span className="ca-pill">{count(s.observations||0, "observation(s)")}</span>
   <span className={"ca-pill "+(s.awaiting?"ca-warn":"ca-ok")}>{s.awaiting||0} awaiting approval</span>
   <span className={"ca-pill "+(s.unknown?"ca-bad":"ca-ok")}>{s.unknown||0} unknown outcome</span>
   <span className="ca-pill ca-ok">{s.executed||0} actions executed</span>
   <span className="ca-pill ca-ok">{s.live_browser||0} live-browser proof</span>
   <span className="ca-pill ca-ok">{s.live_desktop||0} live-desktop proof</span>
   <span className="ca-pill ca-ok">{s.live_terminal||0} live-terminal proof</span>
   <span className="ca-pill">{s.simulated||0} simulated</span>
   <span className={"ca-pill "+(data.executor_configured?"ca-ok":"ca-warn")}>
    executor {data.executor_configured?"configured":"not configured — approved calls queue"}</span>
   <button disabled={busy} onClick={()=>act({action:"sample"},"Sample target, task, observations and guarded navigate loaded")}>
    <Play size={15}/> Load sample</button>
   <button disabled={busy} onClick={load}><RefreshCw size={15}/> Refresh</button>
  </StatBar>
  <div className="ca-controls">{(data.controls||[]).map((c,i)=>
   <span key={c}><ShieldCheck size={14}/> {i+1}. {c}</span>)}</div>

  <article className="card stack ca-card"><h2>Targets</h2>
   {!targets.length&&<small>No targets yet — load the sample or register an isolated VM.</small>}
   {targets.map(t=><div key={t.id} className="ca-row">
    <div><strong>{t.name}</strong> <span className="ca-tag">{words(t.kind)}</span>
     <span className="ca-tag">{t.executor_kind}</span>
     <span className={"ca-tag "+(t.status==="active"?"ca-ok":"ca-warn")}>{words(t.status)}</span>
     <div><small>{t.os||"OS not set"} · {t.environment} · owner {t.owner||"—"} ·
      {t.account_privilege} account · credentials host-mediated
      {t.credential_ref?` (${t.credential_ref})`:""}</small></div>
     <small>egress: {(t.egress_allowlist||[]).join(", ")||"none declared"} ·
      single-target · provenance {t.signature_status}
      {t.image_digest?` · ${t.image_digest.slice(0,19)}…`:""}
      {t.signer?` · ${t.signer}`:""}</small>
     {(t.warnings||[]).map(w=><div key={w}><small className="ca-warn-text">⚠ {w}</small></div>)}
    </div>
    <div className="row wrap">
     <button disabled={busy} onClick={()=>act({action:"target_state",target_id:t.id,state:"active"},"Target active")}><Play size={14}/> Active</button>
     <button disabled={busy} onClick={()=>act({action:"target_state",target_id:t.id,state:"paused"},"Target paused")}><Pause size={14}/> Pause</button>
     <button disabled={busy} onClick={()=>act({action:"target_state",target_id:t.id,state:"takeover"},"Operator takeover")}><Hand size={14}/> Take over</button>
     <button disabled={busy} onClick={()=>act({action:"target_state",target_id:t.id,state:"killed"},"Target killed")}><OctagonX size={14}/> Kill</button>
    </div></div>)}
   <details><summary>Register target</summary>
    <div className="ca-form">
     <label>Name<input value={target.name} onChange={e=>tf("name",e.target.value)} placeholder="lab-vm-02"/></label>
     <label>Kind<select value={target.kind} onChange={e=>tf("kind",e.target.value)}>
      {["vm","cloud_vm","physical","browser","terminal"].map(k=><option key={k} value={k}>{k}</option>)}</select></label>
     <label>OS<input value={target.os} onChange={e=>tf("os",e.target.value)}/></label>
     <label>Environment<input value={target.environment} onChange={e=>tf("environment",e.target.value)}/></label>
     <label>Owner<input value={target.owner} onChange={e=>tf("owner",e.target.value)}/></label>
     <label>Account<select value={target.account_privilege} onChange={e=>tf("account_privilege",e.target.value)}>
      {["least","standard","admin"].map(k=><option key={k} value={k}>{k}</option>)}</select></label>
     <label>Executor<select value={target.executor_kind} onChange={e=>tf("executor_kind",e.target.value)}>
      <option value="stub">stub (simulated, explicit)</option>
      <option value="bundled_browser">bundled browser (real Chromium)</option>
      <option value="bundled_desktop">bundled desktop+terminal (real Xvnc, fixed profiles)</option>
      <option value="external_noca">external NOCA (optional)</option>
      <option value="custom">custom external</option></select></label>
     <label>Endpoint host<input value={target.endpoint_host} onChange={e=>tf("endpoint_host",e.target.value)} placeholder="lab-vm-02.internal.example"/></label>
     <label>Egress allowlist<input value={target.egress_allowlist} onChange={e=>tf("egress_allowlist",e.target.value)} placeholder="host1.example, models.example"/></label>
     <label>Credential ref (label only)<input value={target.credential_ref} onChange={e=>tf("credential_ref",e.target.value)} placeholder="vault:computer/lab-vm-02"/></label>
     <label>Image digest<input value={target.image_digest} onChange={e=>tf("image_digest",e.target.value)} placeholder="sha256:…"/></label>
     <label>Signature<select value={target.signature_status} onChange={e=>tf("signature_status",e.target.value)}>
      {["unsigned","unverified","verified"].map(k=><option key={k} value={k}>{k}</option>)}</select></label>
     <label>Signer<input value={target.signer} onChange={e=>tf("signer",e.target.value)}/></label>
    </div>
    <button disabled={busy||!target.name} onClick={()=>act({action:"create_target",...target},"Target registered")}>Register target</button>
   </details>
  </article>

  <article className="card stack ca-card"><h2>Computer tasks</h2>
   {!tasks.length&&<small>No tasks yet.</small>}
   {tasks.map(t=>{const tObs=obs.filter(o=>o.task_id===t.id),
     tCalls=calls.filter(c=>c.task_id===t.id),
     tEv=evidence.filter(e=>e.task_id===t.id);
    return <div key={t.id} className="ca-task">
     <div className="row wrap"><strong>#{t.id} {t.goal}</strong>
      <span className={"ca-tag "+(t.status==="completed"?"ca-ok":"ca-warn")}>{words(t.status)}</span>
      <small>planner {t.planner_model} · executor {t.executor_model} · assessor {t.assessor_model}</small></div>
     <small>Requirements: {(t.requirements||[]).map((r,i)=>{
       const e=tEv.find(x=>x.requirement===r);
       return <span key={r} className="ca-req">{e?"✓":"○"} {r}{e?` ${e.citation}`:""}{i<(t.requirements.length-1)?" · ":""}</span>;})}</small>
     <div className="row wrap">
      {["desktop","browser","terminal"].map(surface=>
       <button key={surface} disabled={busy} onClick={()=>act({action:"observe",task_id:t.id,surface},`${surface} observed (read-only stub)`)}>
        <Camera size={14}/> Observe {surface}</button>)}
      <button disabled={busy} onClick={()=>act({action:"task_state",task_id:t.id,state:"takeover"},"Task takeover")}><Hand size={14}/> Take over</button>
      <button disabled={busy} onClick={()=>act({action:"task_state",task_id:t.id,state:"killed"},"Task killed")}><OctagonX size={14}/> Kill</button>
      <button disabled={busy} onClick={()=>act({action:"task_state",task_id:t.id,state:"active"},"Task resumed to planned")}><Play size={14}/> Resume</button>
     </div>
     {tObs.slice(0,6).map(o=><div key={o.id} className="ca-obs">
      <span className="ca-tag">{o.ref}</span> {o.surface} v{o.version} · {o.summary}
      <small> hash {o.hash.slice(0,12)}… · {o.source}</small>
      <button disabled={busy} onClick={()=>act({action:"propose_call",task_id:t.id,
        observation_id:o.id,tool:`${o.surface}.observe`,
        args:{surface:o.surface,intent:"read-only confirmation"},
        reason:"Confirm current surface state before any guarded action"},
        "Exact call proposed")}>Propose exact call</button>
      {o.surface==="browser"&&<>
       <button disabled={busy} onClick={()=>act({action:"propose_call",task_id:t.id,
         observation_id:o.id,tool:"browser.navigate",
         args:{url:"https://lab-vm-01.internal.example/"},
         reason:"Guarded navigate inside egress allowlist"},
         "Guarded navigate proposed")}><Globe size={14}/> Navigate</button>
       <button disabled={busy} onClick={()=>act({action:"propose_call",task_id:t.id,
         observation_id:o.id,tool:"browser.click",args:{selector:"#main"},
         reason:"Guarded browser click bound to observation"},
         "Guarded click proposed")}><MousePointerClick size={14}/> Click</button>
       <button disabled={busy} onClick={()=>act({action:"propose_call",task_id:t.id,
         observation_id:o.id,tool:"browser.type",
         args:{selector:"#search",text:"virgo",submit:false},
         reason:"Guarded browser type, bounded text"},
         "Guarded type proposed")}><Keyboard size={14}/> Type</button></>}
      {o.surface==="desktop"&&<>
       <button disabled={busy} onClick={()=>act({action:"propose_call",task_id:t.id,
         observation_id:o.id,tool:"desktop.click",args:{x:640,y:360,button:"left"},
         reason:"Guarded desktop click bound to observation"},
         "Desktop click proposed")}><MousePointerClick size={14}/> Desktop click</button>
       <button disabled={busy} onClick={()=>act({action:"propose_call",task_id:t.id,
         observation_id:o.id,tool:"desktop.key",args:{key:"Escape"},
         reason:"Guarded desktop key, bounded catalog"},
         "Desktop key proposed")}><Keyboard size={14}/> Key</button></>}
      {o.surface==="terminal"&&
       <button disabled={busy} onClick={()=>act({action:"propose_call",task_id:t.id,
         observation_id:o.id,tool:"terminal.run_profile",
         args:{profile:"disk_usage"},
         reason:"Fixed read-only diagnostic profile, no shell"},
         "Terminal profile proposed")}><TerminalSquare size={14}/> Disk profile</button>}
      {(t.requirements||[]).map(r=><button key={r} disabled={busy}
        onClick={()=>act({action:"evidence",task_id:t.id,requirement:r,
         observation_id:o.id,verdict:"pass",note:"Assessor citation"},
         `Evidence cited ${o.ref}`)}>Cite for “{r.slice(0,28)}…”</button>)}
     </div>)}
     {tCalls.map(c=><div key={c.id} className="ca-call">
      <strong>{c.tool}</strong> <span className="ca-tag">{words(c.status)}</span>
      <small> exact {c.exact_hash.slice(0,12)}… · bound [O{c.observation_id}] ·
       expires {fmtTime(c.expires_at)} · {c.reason}
       {c.outcome?` · ${c.outcome}`:""}
       {c.result?.output?` · ${c.result.output.slice(0,180)}`:""}
       {c.bridge?.incident_id?` · incident #${c.bridge.incident_id}`:""}
       {c.bridge?.finding_id?` · finding #${c.bridge.finding_id}`:""}</small>
      <div className="row wrap">
       {c.status==="proposed"&&<>
        <button disabled={busy} onClick={()=>act({action:"approve_call",call_id:c.id},"Approved — dispatch to isolated executor when ready")}><Check size={14}/> Approve exact call</button>
        <button disabled={busy} onClick={()=>act({action:"reject_call",call_id:c.id,reason:"operator rejected"},"Call rejected")}><X size={14}/> Reject</button></>}
       {["proposed","approved","approved_not_executed"].includes(c.status)&&
        <button disabled={busy} onClick={()=>act({action:"mark_unknown",call_id:c.id},"Outcome unknown — reconcile, never replay")}><HelpCircle size={14}/> Mark unknown</button>}
       {["approved","approved_not_executed"].includes(c.status)&&
        <button disabled={busy} onClick={()=>act({action:"dispatch_call",call_id:c.id},
         "Dispatched to isolated executor")}><Send size={14}/> Dispatch to executor</button>}
       {["executed","reconciled"].includes(c.status)&&
        <button disabled={busy} onClick={()=>act({action:"bridge_incident",call_id:c.id,
         severity:"medium",reason:"Explicit operator bridge of computer evidence"},
         "Evidence bridged to incident")}><Link2 size={14}/> Bridge to incident</button>}
       {c.status==="unknown"&&latestObs(t.id,"desktop")&&
        <button disabled={busy} onClick={()=>act({action:"reconcile",call_id:c.id,
          observation_id:latestObs(t.id,"desktop").id,
          outcome:"confirmed_not_done",note:"Fresh observation shows no effect; not replayed"},
          "Reconciled without replay")}><Scale size={14}/> Reconcile (no replay)</button>}
      </div></div>)}
     <button disabled={busy||t.status==="completed"}
      onClick={()=>act({action:"complete",task_id:t.id},"Task completed — evidence gate passed")}>
      <ShieldCheck size={15}/> Complete (evidence gate)</button>
    </div>;})}
   <details><summary>Plan task</summary>
    <div className="ca-form">
     <label>Target<select value={task.target_id} onChange={e=>kf("target_id",e.target.value)}>
      <option value="">Choose target</option>
      {targets.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select></label>
     <label>Goal<input value={task.goal} onChange={e=>kf("goal",e.target.value)}/></label>
     <label>Requirements (one per line)<textarea rows={3} value={task.requirements}
      onChange={e=>kf("requirements",e.target.value)}/></label>
     <label>Planner model<input value={task.planner_model} onChange={e=>kf("planner_model",e.target.value)}/></label>
     <label>Executor model<input value={task.executor_model} onChange={e=>kf("executor_model",e.target.value)}/></label>
     <label>Assessor model<input value={task.assessor_model} onChange={e=>kf("assessor_model",e.target.value)}/></label>
    </div>
    <button disabled={busy||!task.target_id||!task.goal}
     onClick={()=>act({action:"create_task",...task,target_id:Number(task.target_id)},"Task planned")}>Plan task</button>
   </details>
  </article>
 </section>;
}
