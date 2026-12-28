"use client";
import {useId,useState,type ReactNode} from "react";
import {ArrowRight,Check,ChevronDown,CircleHelp,Clock3,ExternalLink,Info,LoaderCircle} from "lucide-react";
import {formatDuration,QUERY_STAGE_LABEL,roundDuration,type Plan,type QueryStage,type Verification} from "@/lib/commute";
import ModeIcon from "./mode-icon";
import AnimatedCollapse from "./animated-collapse";
import InlineNotice from "./inline-notice";
import {userMessage} from "@/lib/feedback";
import RouteReviewDialog from "./route-review-dialog";

const date=(value:string)=>new Intl.DateTimeFormat("zh-CN",{month:"numeric",day:"numeric",timeZone:"Asia/Shanghai"}).format(new Date(value));

function OverLimitPlans({summary,defaultOpen,children}:{summary?:ReactNode;defaultOpen:boolean;children:ReactNode}) {
  const [override,setOverride]=useState<boolean|null>(null);
  const open=override??defaultOpen;
  const id=useId();
  return <div>
    <button type="button" className={summary?"over-limit-toggle result-status":"over-limit-toggle"} aria-expanded={open} aria-controls={id} onClick={()=>setOverride(!open)}>
      {summary??"未达标方案"}<ChevronDown size={16} className={open?"rotated":""} aria-hidden="true"/>
    </button>
    <AnimatedCollapse open={open} id={id}>
      <div className="route-list">{children}</div>
    </AnimatedCollapse>
  </div>;
}

function RouteSource({plan,onReview}:{plan:Plan;onReview:()=>void}) {
  const [open,setOpen]=useState(false);
  return <div className="route-source">
    <div className="route-detail-actions">
      <button className="route-review-button" aria-haspopup="dialog" aria-controls="route-review-dialog" onClick={onReview}><ExternalLink size={15} aria-hidden="true"/>上高德看路线</button>
      <button className="route-source-toggle" aria-expanded={open} aria-controls={`source-${plan.id}`} onClick={()=>setOpen(value=>!value)}>数据与计算口径<ChevronDown size={13} className={open?"rotated":""} aria-hidden="true"/></button>
    </div>
    <AnimatedCollapse open={open} id={`source-${plan.id}`}>
      <div className="route-source-content">
        {plan.note&&<p>{plan.note}</p>}
        {plan.originalReferenceDuration!=null&&<p>高德站间参考总时长：{formatDuration(plan.originalReferenceDuration)}</p>}
        <p>路线数据：{date(plan.measuredAt)}。不足30秒舍去，30秒及以上进一分，每段至少1分钟；各段先取整再相加。</p>
      </div>
    </AnimatedCollapse>
  </div>;
}

export default function RouteResults({result,plans,selectedPlan,loading,queryStage,stopped,retained,error,onRetry,onSelect,onStop}:{
  result?:Verification;plans:Plan[];selectedPlan:Plan|null;loading:boolean;queryStage:QueryStage;stopped:boolean;retained:boolean;error:string;onRetry:()=>void;
  onSelect:(plan:Plan)=>void;onStop:()=>void;
}) {
  const [reviewPlan,setReviewPlan]=useState<Plan|null>(null);
  const best=plans.find(p=>p.qualified);
  const comparing=loading&&best?.mode==="metro"&&queryStage==="metro-segmented";
  const issues=error?[error]:result?.errors??[];
  const warning=[...new Set(issues.map(value=>userMessage(value,"部分路线暂时无法核验")))].join(" ");
  const previous=retained&&result?.measuredAt?`上次核验 ${new Date(result.measuredAt).toLocaleString("zh-CN",{timeZone:"Asia/Shanghai",month:"numeric",day:"numeric",hour:"2-digit",minute:"2-digit"})}`:"";
  const status=loading&&retained?"正在更新路线":best?(comparing?"已达标，继续比较分段方案":"通勤时间达标"):loading?`正在查询${QUERY_STAGE_LABEL[queryStage]}方案`:stopped?"核验已停止":warning||!plans.length?"暂未完成核验":!result?.complete?"暂未确认通勤时间":"已查方案超出时限";
  const overLimit=plans.filter(plan=>!plan.qualified);
  const localSummary=!best&&result?.localSearch&&<p className="local-search-summary">本地已比较 {result.localSearch.total} 个组合{result.localSearch.bestDuration!==null&&<> · 估算最短 {formatDuration(result.localSearch.bestDuration)}</>}</p>;
  const onlyOverLimit=!best&&overLimit.length>0&&result?.complete&&!loading&&!warning&&!stopped&&!retained;
  const sharedTag=!loading&&result?.reused&&<span className="shared-result-tag" title={`${date(result.measuredAt)} 核验`}>云端结果</span>;
  const renderPlan=(plan:Plan)=>{
    const expandable=plan.mode==="metro";
    const selected=selectedPlan?.id===plan.id;
    const open=expandable&&selected;
    const detailsId=`route-${plan.id}`;
    const displayedDuration=roundDuration(plan.duration);
    const source=result?.provenance?.[plan.direction??"to-office"];
    const sourceLabel=source==="fallback"?"沿用上次":source==="shared"&&!result?.reused?"云端结果":"";
    const direction=plan.direction==="to-home"?"工区 → 住宅":"住宅 → 工区";
    const showCalculationNote=plan.metroMethod==="segmented"&&plan.source==="amap"&&displayedDuration>=18*60&&displayedDuration<=20*60;
    return <article className={`route-card ${open?"active":""} ${!plan.qualified?"is-over-limit":""}`} key={plan.id}>
      <div className={`route-card-heading ${!expandable?"surface-route":""}`}>
      <button className="route-card-main" aria-expanded={expandable?open:undefined} aria-controls={expandable?detailsId:undefined} aria-pressed={!expandable?selected:undefined} onClick={()=>onSelect(plan)}>
        <span className={`mode-badge ${plan.mode}`}><ModeIcon mode={plan.mode}/></span>
        <span className="route-card-title"><strong>{plan.title}</strong><small>{direction}{sourceLabel&&` · ${sourceLabel} ${date(plan.measuredAt)}`}{!plan.qualified&&` · 超出 ${formatDuration(plan.duration-plan.limit)}`}</small></span>
        <span className="route-card-time"><strong>{formatDuration(plan.duration)}</strong>{plan.qualified&&<Check size={14} aria-label="符合房补条件"/>}</span>
        {expandable&&<ChevronDown size={16} className={open?"rotated":""} aria-hidden="true"/>}
      </button>
      {!expandable&&<button className="route-review-icon" aria-label={`上高德看路线：${plan.title}`} title="上高德看路线" aria-haspopup="dialog" aria-controls="route-review-dialog" onClick={()=>setReviewPlan(plan)}><ExternalLink size={17} aria-hidden="true"/></button>}
      </div>
      {expandable&&<AnimatedCollapse open={open} id={detailsId}>
      <div className="route-details">
        <ol className="route-timeline">
          {plan.legs.map((leg,index)=>{
            return <li className="timeline-leg" key={index}>
              <span className={`timeline-node ${leg.mode}`}><ModeIcon mode={leg.mode} size={15}/></span>
              <div className="timeline-content">
                <div className="leg-meta"><span>{leg.label}</span><b>{formatDuration(leg.duration)}</b></div>
                <p className="leg-endpoints"><span>{leg.from}</span><ArrowRight size={12} aria-hidden="true"/><span>{leg.to}</span></p>
              </div>
            </li>;
          })}
        </ol>
        {plan.legs.length>1&&<div className="calculation">
          <div className="calculation-sum" aria-label="分段时长相加">{plan.legs.map(l=>formatDuration(l.duration)).join(" + ")}<span>= {formatDuration(plan.duration)}</span></div>
          {showCalculationNote&&<p className="calculation-note"><Info size={13} aria-hidden="true"/><span>高德 API 和 App 的用时可能不同。地铁按 9:00 查询，可在 App 将出发时间设为 9:00 再核对。接驳段也可换成步行或自行车，看看是否更快。</span></p>}
        </div>}
        <RouteSource plan={plan} onReview={()=>setReviewPlan(plan)}/>
      </div>
      </AnimatedCollapse>}
    </article>;
  };
  return <section className="results-section" aria-label="地点核验结果">
    {!onlyOverLimit&&(loading||(!retained&&plans.length>0)||(!warning&&!stopped))&&<div className={`result-status ${best&&!retained?"pass":""}`} role="status" aria-live="polite">
      {best&&!retained?<Check size={21} aria-hidden="true"/>:loading?<LoaderCircle size={20} className="spin" aria-hidden="true"/>:<CircleHelp size={20} aria-hidden="true"/>}
      <h2 key={status} className="status-label">{status}</h2>
      {sharedTag}
      {loading&&<button className="text-button" onClick={onStop}>停止</button>}
    </div>}
    {stopped&&<InlineNotice tone="info" onAction={onRetry}>{retained?`已停止更新，${previous}`:"本次核验已停止"}</InlineNotice>}
    {!overLimit.length&&localSummary}
    {!!warning&&!loading&&!stopped&&<InlineNotice onAction={onRetry}>{warning}{previous&&<small>{previous} · 沿用原路线</small>}</InlineNotice>}
    {plans.length>0&&<div className={onlyOverLimit?undefined:"route-list"}>
      {plans.filter(plan=>plan.qualified).map(renderPlan)}
      {overLimit.length>0&&<OverLimitPlans defaultOpen={!best&&!onlyOverLimit} summary={onlyOverLimit?<>
        <Clock3 aria-hidden="true"/>
        <span className="status-label" aria-live="polite">{status}</span>
        {sharedTag}
      </>:undefined}>
        {overLimit.map(renderPlan)}
        {localSummary}
      </OverLimitPlans>}
    </div>}

    <RouteReviewDialog plan={reviewPlan} onClose={()=>setReviewPlan(null)}/>
  </section>;
}
