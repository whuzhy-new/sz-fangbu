"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Copy, Plug, X } from "lucide-react";
import { HOUSING_MCP_URL } from "@/lib/housing-mcp-links";

const clients = ["Codex", "Claude Code", "DeepSeek Harness", "其他 Agent"] as const;
const serverName = "shenzhen-housing";
const codexCommand = `codex mcp add ${serverName} --url ${HOUSING_MCP_URL}`;
const claudeCommand = `claude mcp add --transport http --scope user ${serverName} ${HOUSING_MCP_URL}`;
const dshConfig = JSON.stringify([{insert:[{
  id:"shenzhen-housing-mcp",
  name:"@deepseek-ai/dsh-mcp-client",
  config:{serverName, transport:"streamable-http", url:HOUSING_MCP_URL},
}]}], null, 2);
const dshCommands = [
  "dsh plugin --profile web add @deepseek-ai/dsh-mcp-client",
  "dsh web --patch ./shenzhen-housing.cordis.yml",
].join("\n");
const agentConfig = JSON.stringify({mcpServers:{[serverName]:{type:"http", url:HOUSING_MCP_URL}}}, null, 2);

function CopyBlock({label, value}:{label:string; value:string}) {
  const [status, setStatus] = useState<"idle"|"copied"|"error">("idle");
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setStatus("copied");
    } catch {
      setStatus("error");
    }
  }
  return <div className="mcp-copy-block">
    <div className="mcp-copy-heading">
      <strong>{label}</strong>
      <button type="button" className="mcp-copy-button" aria-label={`复制${label}`} onClick={copy}>
        {status === "copied" ? <Check size={14} aria-hidden="true"/> : <Copy size={14} aria-hidden="true"/>}
        {status === "copied" ? "已复制" : "复制"}
      </button>
    </div>
    <pre tabIndex={0} aria-label={label}><code>{value}</code></pre>
    <p role="status" className={status === "error" ? "mcp-copy-error" : "sr-only"}>
      {status === "error" ? "复制失败，请选中内容手动复制。" : status === "copied" ? `已复制${label}` : ""}
    </p>
  </div>;
}

export default function McpSetupDialog({open, onClose}:{open:boolean; onClose:()=>void}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const [client, setClient] = useState<(typeof clients)[number]>("Codex");

  useEffect(() => {
    const node = dialog.current;
    if (open && node && !node.open) {
      node.showModal();
      node.scrollTop = 0;
      closeButton.current?.focus();
    }
  }, [open]);

  function close() {
    dialog.current?.close();
  }

  return <dialog ref={dialog} id="mcp-setup-dialog" className="info-modal mcp-setup-dialog"
    aria-labelledby="mcp-setup-title" onClose={onClose}
    onClick={event => {if (event.target === event.currentTarget) close();}}>
    <div className="mcp-setup-body">
      <header className="mcp-setup-header">
        <div className="mcp-setup-title">
          <span className="mcp-setup-icon"><Plug size={19} aria-hidden="true"/></span>
          <div><h2 id="mcp-setup-title">MCP 接入</h2><p>Streamable HTTP · 无需登录</p></div>
        </div>
        <button ref={closeButton} type="button" className="icon-button modal-close" aria-label="关闭 MCP 接入" onClick={close}>
          <X size={19} aria-hidden="true"/>
        </button>
      </header>

      <div className="mcp-client-options" role="group" aria-label="选择 Agent 客户端">
        {clients.map(name => <button type="button" key={name} aria-pressed={client === name}
          onClick={() => setClient(name)}>{name}</button>)}
      </div>

      <section className="mcp-client-panel" aria-label={`${client} 接入方式`} key={client}>
        {client === "Codex" && <CopyBlock label="安装命令" value={codexCommand}/>}
        {client === "Claude Code" && <CopyBlock label="安装命令" value={claudeCommand}/>}
        {client === "DeepSeek Harness" && <>
          <p>将 JSON 保存为 <code>shenzhen-housing.cordis.yml</code>。</p>
          <CopyBlock label="JSON 配置" value={dshConfig}/>
          <CopyBlock label="启动命令" value={dshCommands}/>
        </>}
        {client === "其他 Agent" && <>
          <CopyBlock label="MCP 地址" value={HOUSING_MCP_URL}/>
          <CopyBlock label="JSON 配置" value={agentConfig}/>
        </>}
      </section>

      <footer className="mcp-setup-example">
        <span>连接后可以问</span>
        <q>阳光带海滨城彩虹之岸到深圳湾工区，通勤达标吗？</q>
      </footer>
    </div>
  </dialog>;
}
