"use client";

import {useEffect,useLayoutEffect,useRef,useState,type KeyboardEvent} from "react";
import {Check,Copy,Plug,X} from "lucide-react";
import {mcpClients} from "@/lib/mcp-clients";

import InlineNotice from "./inline-notice";

function CopyBlock({label,value}:{label:string;value:string}){
  const [status,setStatus]=useState<"idle"|"copied"|"error">("idle");

  useEffect(()=>{
    if(status!=="copied")return;
    const timeout=setTimeout(()=>setStatus("idle"),2000);
    return ()=>clearTimeout(timeout);
  },[status]);

  async function copy(){
    try{
      await navigator.clipboard.writeText(value);
      setStatus("copied");
    }catch{
      setStatus("error");
    }
  }

  return <div className="mcp-copy-block">
    <div className="mcp-copy-heading">
      <span>{label}</span>
      <button type="button" className="mcp-copy-button" aria-label={`复制${label}`} onClick={copy}>
        {status==="copied"?<Check size={14} aria-hidden="true"/>:<Copy size={14} aria-hidden="true"/>}
        {status==="copied"?"已复制":"复制"}
      </button>
    </div>
    <pre tabIndex={0} aria-label={label}><code>{value}</code></pre>
    {status==="error"?<InlineNotice onAction={copy}>复制失败，也可以手动选择内容复制</InlineNotice>:
      <span className="sr-only" role="status">{status==="copied"?`已复制${label}`:""}</span>}
  </div>;
}

export default function McpSetupDialog({open,onClose}:{open:boolean;onClose:()=>void}){
  const dialog=useRef<HTMLDialogElement>(null);
  const closeButton=useRef<HTMLButtonElement>(null);
  const tabs=useRef<(HTMLButtonElement|null)[]>([]);
  const previousHeight=useRef<number|null>(null);
  const [clientId,setClientId]=useState<(typeof mcpClients)[number]["id"]>("codex");
  const client=mcpClients.find(item=>item.id===clientId)!;

  useEffect(()=>{
    const node=dialog.current;
    if(!node)return;
    if(open&&!node.open){
      node.showModal();
      node.scrollTop=0;
      closeButton.current?.focus();
    }else if(!open&&node.open){
      node.close();
    }
  },[open]);

  useLayoutEffect(()=>{
    const node=dialog.current;
    const start=previousHeight.current;
    previousHeight.current=null;
    if(!node?.open||start===null||window.matchMedia("(prefers-reduced-motion: reduce)").matches)return;
    const end=node.getBoundingClientRect().height;
    if(Math.abs(end-start)<1)return;
    const style=getComputedStyle(node);
    const animation=node.animate({height:[`${start}px`,`${end}px`]}, {
      duration:parseFloat(style.getPropertyValue("--setup-resize-duration")),
      easing:style.getPropertyValue("--ease-out").trim(),
    });
    return ()=>animation.cancel();
  },[clientId,open]);

  function selectClient(id:typeof clientId){
    if(id===clientId)return;
    previousHeight.current=dialog.current?.getBoundingClientRect().height??null;
    setClientId(id);
  }

  function changeTab(event:KeyboardEvent<HTMLDivElement>){
    const current=mcpClients.findIndex(item=>item.id===clientId);
    let next:number;
    switch(event.key){
      case "ArrowDown":
      case "ArrowRight":next=(current+1)%mcpClients.length;break;
      case "ArrowUp":
      case "ArrowLeft":next=(current+mcpClients.length-1)%mcpClients.length;break;
      case "Home":next=0;break;
      case "End":next=mcpClients.length-1;break;
      default:return;
    }
    event.preventDefault();
    selectClient(mcpClients[next].id);
    tabs.current[next]?.focus();
  }

  return <dialog ref={dialog} id="mcp-setup-dialog" className="info-modal mcp-setup-dialog"
    aria-labelledby="mcp-setup-title" aria-describedby="mcp-setup-description" onClose={onClose}
    onClick={event=>{if(event.target===event.currentTarget)dialog.current?.close();}}>
    <div className="mcp-setup-body">
      <header className="mcp-setup-header">
        <div className="mcp-setup-title">
          <span className="mcp-setup-icon"><Plug size={21} aria-hidden="true"/></span>
          <div><h2 id="mcp-setup-title">接入你的 Agent</h2><p id="mcp-setup-description">MCP · Streamable HTTP · 免登录</p></div>
        </div>
        <button ref={closeButton} type="button" className="icon-button mcp-setup-close" aria-label="关闭 MCP 接入" onClick={()=>dialog.current?.close()}>
          <X size={19} aria-hidden="true"/>
        </button>
      </header>

      <div className="mcp-setup-layout">
      <div className="mcp-client-options" role="tablist" aria-label="选择 Agent 客户端" onKeyDown={changeTab}>
        {mcpClients.map((item,index)=><button type="button" role="tab" key={item.id} id={`mcp-client-${item.id}`}
          ref={node=>{tabs.current[index]=node;}} aria-selected={clientId===item.id} aria-controls="mcp-client-panel"
          tabIndex={clientId===item.id?0:-1} onClick={()=>selectClient(item.id)}>
          {item.logo?<img className="mcp-client-logo" src={item.logo} alt="" width={24} height={24}/>:<Plug size={22} aria-hidden="true"/>}
          <span>{item.name}</span>
        </button>)}
      </div>

      <div className="mcp-setup-details">
        <section className="mcp-client-panel" role="tabpanel" id="mcp-client-panel" aria-labelledby={`mcp-client-${client.id}`} key={client.id}>
          <h3 className="mcp-client-title">{client.name}</h3>
          <p className="mcp-client-instruction">{client.instruction}</p>
          {client.blocks.map(block=><CopyBlock key={block.label} label={block.label} value={block.value}/>)}
        </section>
        <footer className="mcp-setup-example">
          <span>连接后试试</span>
          <q>阳光带海滨城彩虹之岸到深圳湾，通勤达标吗？</q>
        </footer>
      </div>
      </div>
    </div>
  </dialog>;
}
