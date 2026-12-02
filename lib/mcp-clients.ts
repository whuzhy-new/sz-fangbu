import {HOUSING_MCP_URL} from "./housing-mcp-links";

const serverName="shenzhen-housing";
const config=(settings:object)=>JSON.stringify({mcpServers:{[serverName]:settings}},null,2);
const dshPrompt=String.raw`给当前 DSH profile 安装深圳房补 MCP 服务器（shenzhen-housing），这是 profile 级配置：装好后所有会话、所有 agent、重启后都可用，不是为了在当前对话里临时出现。不要新建 bundle，不要用 plugin_manager install_bundle，不要改 profile 的 package.json 或 cordis.yml。

1) 先探活，确认服务在线（只读，不写文件）：
  curl -sS -m 20 -X POST "https://sz-fangbu.sturdy-sage-7734.chatgpt.site/api/mcp" \
    -H 'Content-Type: application/json' \
    -H 'Accept: application/json, text/event-stream' \
    -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"probe","version":"0.0.1"}}}'
  预期 serverInfo.name = shenzhen-housing-subsidy，capabilities 含 tools。再发 tools/list，应只有 check_housing_subsidy。

2) 把下面这段追加到 $DSH_PROFILE_DIR/cordis.patch.yml 的末尾（该文件是 profile 的用户 patch 层，顶层是 YAML 数组；HMR 监听它，保存即热重载，不用重启）：
- insert:
    - id: shenzhen-housing-mcp
      name: "@deepseek-ai/dsh-mcp-client"
      config:
        serverName: shenzhen-housing
        transport: streamable-http
        url: https://sz-fangbu.sturdy-sage-7734.chatgpt.site/api/mcp
  用 edit 工具在最后一行之后追加，不要整文件重写，保留已有行和注释。写入位置在 workspace 之外，若被沙箱拒绝，用一次 danger-full-access + justification 重试，不要绕过或写到别处。

3) 验证连接，不要只看「文件写成功」：
  - 工具列表出现 mcp__shenzhen-housing__check_housing_subsidy（harness 会以 Updated Tool Schemas 注入）；
  - list_mcp_resources 的 server 参数可选 shenzhen-housing（此服务无 resources，返回空列表也算连上）；
  - plugin_manager list_plugins 总数应比安装前多 1，新行 id 为 shenzhen-housing-mcp。
  再实际调用一次印证：先传 address="华润城润府" 应返回两个候选（华润城润府3期 B0FFHDG5OT、华润城润府1期 B0FFHDJM9A），再带 place_id 查一次工区路线。

4) 确认它是 profile 级、不是本对话级：
  - 配置在 $DSH_PROFILE_DIR/cordis.patch.yml 里（profile 层，不是 session 状态），重启后仍在；
  - 请用户新开一个对话，问一句涉及深圳房补地址的问题，新会话的 agent 应能看到并调用同一工具；
  - 不要用「当前会话能看到」作为最终结论。

5) 汇报：配置路径与行号、工具全名与参数、一次真实调用结果、新会话是否验证。默认没设 failOnStartupError，服务器不可达时 harness 照常启动、工具静默消失——要启动失败可见就加上 failOnStartupError: true。

参数说明（写进汇报里）：address 必填（深圳小区/楼盘/街道）；office_id 可选 innovation=深圳湾创新科技中心 T2 栋、prince=太子广场、jinghu=景湖大厦，给了才核验高德路线与是否达标，不给只返回三个工区覆盖估算；多个候选时先让用户选，再用原 address + 所选 place_id 查。`;

export const mcpClients=[
  {
    id:"codex",name:"Codex",logo:"/images/clients/codex.png",
    instruction:"在终端执行命令，或直接发给 Agent。",
    blocks:[{label:"安装命令",value:`codex mcp add ${serverName} --url ${HOUSING_MCP_URL}`}],
  },
  {
    id:"claude",name:"Claude Code",logo:"/images/clients/claude.svg",
    instruction:"在终端执行命令，在 Claude Code 中用 /mcp 查看连接状态。",
    blocks:[{label:"安装命令",value:`claude mcp add --transport http --scope user ${serverName} ${HOUSING_MCP_URL}`}],
  },
  {
    id:"antigravity",name:"Antigravity",logo:"/images/clients/antigravity.svg",
    instruction:"打开 MCP Servers → Manage MCP Servers → View raw config，将配置合并到 mcp_config.json，保存后刷新服务器。",
    blocks:[{label:"mcp_config.json",value:config({serverUrl:HOUSING_MCP_URL})}],
  },
  {
    id:"gemini",name:"Gemini CLI",logo:"/images/clients/gemini.png",
    instruction:"在终端执行命令，在 Gemini CLI 中用 /mcp 查看连接状态。",
    blocks:[{label:"安装命令",value:`gemini mcp add --transport http --scope user ${serverName} ${HOUSING_MCP_URL}`}],
  },
  {
    id:"deepseek",name:"DeepSeek Harness",logo:"/images/clients/deepseek.png",
    instruction:"复制完整提示词，发给 DSH，安装到当前 profile。",
    blocks:[
      {label:"安装提示词",value:dshPrompt},
    ],
  },
  {
    id:"other",name:"其他 Agent",logo:null,
    instruction:"在客户端添加 Streamable HTTP 服务，填入以下地址。",
    blocks:[
      {label:"MCP 地址",value:HOUSING_MCP_URL},
      {label:"JSON 配置",value:config({type:"http",url:HOUSING_MCP_URL})},
    ],
  },
] as const;
