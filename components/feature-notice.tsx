"use client";

import {useEffect,useRef} from "react";
import {Plug,X} from "lucide-react";
import {mcpClients} from "@/lib/mcp-clients";

// Only bump this ID when publishing a new feature announcement.
const noticeVersion="2026-12-02-mcp-setup";
const noticeStorageKey="shenzhen-housing-map:feature-notice-version";

export default function FeatureNotice({onTry}:{onTry:()=>void}){
  const dialog=useRef<HTMLDialogElement>(null);

  useEffect(()=>{
    const node=dialog.current;
    if(!node||node.open)return;
    try {
      if(localStorage.getItem(noticeStorageKey)===noticeVersion)return;
    } catch {}
    node.showModal();
    try {localStorage.setItem(noticeStorageKey,noticeVersion);}catch {}
  },[]);

  function close(){dialog.current?.close();}

  return <dialog ref={dialog} className="info-modal feature-notice" aria-labelledby="feature-notice-label feature-notice-title"
    onClick={event=>{if(event.target===event.currentTarget)close();}}>
    <div className="feature-notice-body">
      <button type="button" className="icon-button modal-close" aria-label="关闭新功能通知" onClick={close}><X size={19} aria-hidden="true"/></button>
      <p className="feature-notice-label" id="feature-notice-label"><Plug size={16} aria-hidden="true"/>新功能 · MCP</p>
      <h2 id="feature-notice-title">Agent 帮你查房补</h2>
      <p className="feature-notice-description">把小区和工区告诉 Agent，直接查通勤用时和是否达标。</p>
      <div className="feature-notice-clients" aria-label="支持 Codex、Claude Code、Antigravity、Gemini CLI 和 DeepSeek Harness">
        {mcpClients.filter(client=>client.logo).map(client=><img key={client.id} src={client.logo!} alt={client.name} title={client.name} width={28} height={28}/>)}
      </div>
      <div className="feature-notice-actions">
        <button type="button" className="feature-notice-dismiss" onClick={close}>知道了</button>
        <button type="button" className="feature-notice-confirm" autoFocus onClick={()=>{close();onTry();}}>查看接入方式</button>
      </div>
    </div>
  </dialog>;
}
