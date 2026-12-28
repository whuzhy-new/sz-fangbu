"use client";
import {useCallback,useEffect,useRef,useState,type CSSProperties,type FocusEvent} from "react";
import {BookOpenText,Building2,Check,ChevronDown,ChevronRight,Circle,CircleDot,CircleHelp,History,House,Layers,ListOrdered,LoaderCircle,MapPin,Plug,RotateCw,Route,Search,Star,Timer,TrainFront,X} from "lucide-react";
import AtlasMap from "./atlas-map";
import InlineNotice from "./inline-notice";
import {useMapData} from "@/hooks/use-map-data";
import {useSavedPlaces} from "@/hooks/use-saved-places";
import {requestFailure,userMessage} from "@/lib/feedback";
import McpSetupDialog from "./mcp-setup-dialog";
import RouteResults from "./route-results";
import AnimatedCollapse from "./animated-collapse";
import SavedPlaces from "./saved-places";
import ResidenceList from "./residence-list";
import ModeIcon from "./mode-icon";
import {PREFERENCES_KEY,placeKey,readPreferences} from "@/lib/commute-storage";
import {assessMapPick,firstQueryStage} from "@/lib/coverage";
import {visiblePlans} from "@/lib/plan-results";
import {searchResidences} from "@/lib/residences";
import {amapPoiId,placePoiId,LIMITS,METRO_DRILL_DOWN_FROM,MODE_LABEL,QUERY_STAGE_LABEL,ROUND_UP_SECONDS,withinShenzhen,type Coord,type Mode,type Office,type Place,type Plan,type QueryStage,type Verification} from "@/lib/commute";
import type {MapPick} from "@/lib/map-types";

const emptyOffices:Office[]=[];
const modes:Mode[]=["walking","bicycling","metro"];
const officeNames:Record<string,string>={innovation:"深圳湾",jinghu:"景湖",prince:"太子"};
const officeOrder=Object.keys(officeNames);
const OFFICE_SELECTED_KEY="shenzhen-housing-map:office-selected";
const panelTools=[{id:"office",label:"工区",icon:Building2},{id:"residences",label:"小区",icon:House},{id:"layers",label:"图层",icon:Layers},{id:"history",label:"历史",icon:History},{id:"rules",label:"规则",icon:CircleHelp},{id:"guide",label:"指南",icon:BookOpenText}] as const;
type PanelTool=typeof panelTools[number]["id"];

export default function CommuteApp() {
  const [mcpSetupOpen,setMcpSetupOpen]=useState(false);
  const mcpEntry=useRef<HTMLButtonElement>(null);
  const {config,coverage:range,rail}=useMapData();
  const offices=config.value?.offices??emptyOffices;
  const saved=useSavedPlaces();
  const {recent:recentPlaces,favorites}=saved;
  const [cleared,setCleared]=useState<Place[]|null>(null);
  useEffect(()=>{
    if(!cleared)return;
    const timer=setTimeout(()=>setCleared(null),6000);
    return ()=>clearTimeout(timer);
  },[cleared]);
  const [activeId,setActiveId]=useState("innovation");
  const [layers,setLayers]=useState<Record<Mode,boolean>>({walking:true,bicycling:true,metro:true});
  const [showAllPlaces,setShowAllPlaces]=useState(false);
  const coverage=range.value;
  const [query,setQuery]=useState(""),[places,setPlaces]=useState<Place[]>([]);
  const [searching,setSearching]=useState(false),[searchOpen,setSearchOpen]=useState(false),[searchError,setSearchError]=useState(""),[option,setOption]=useState(-1);
  const [searchRequest,setSearchRequest]=useState<{query:string;remote:boolean;localCount:number}|null>(null);
  const [home,setHome]=useState<Place|null>(null),[results,setResults]=useState<Record<string,Verification>>({});
  const [pendingPick,setPendingPick]=useState<MapPick|null>(null);
  const [loading,setLoading]=useState(false),[currentOffice,setCurrentOffice]=useState("");
  const [queryStage,setQueryStage]=useState<QueryStage>("surface");
  const [selectedPlan,setSelectedPlan]=useState<Plan|null>(null),[error,setError]=useState("");
  const [mobileOpen,setMobileOpen]=useState(true),[mobileHeight,setMobileHeight]=useState(0);
  const [isMobile,setIsMobile]=useState(false);
  const [needsOffice,setNeedsOffice]=useState(false);
  const [storageReady,setStorageReady]=useState(false),[storageError,setStorageError]=useState("");
  const [visitedList,setVisitedList]=useState(false);
  const [activeTool,setActiveTool]=useState<PanelTool|null>(null),[savedView,setSavedView]=useState<"recent"|"favorites"|null>(null);
  const [lastTool,setLastTool]=useState<PanelTool|null>(null);
  const preferencesInitialized=useRef(false);
  const mobileContent=useRef<HTMLDivElement>(null),searchInput=useRef<HTMLInputElement>(null),manualPlan=useRef(false);
  const abort=useRef<AbortController|null>(null),requestId=useRef(0),settled=useRef(new Set<string>());
  const activeRef=useRef(activeId);
  const [feedback,setFeedback]=useState<Record<string,{message?:string;stopped?:boolean;retained?:boolean}>>({});
  const state=feedback[activeId];
  const confirmed=!!home&&home.name===query.trim();
  const railRef=useRef(rail.value);
  railRef.current=rail.value;
  activeRef.current=activeId;
  const result=results[activeId],plans=visiblePlans(result?.plans);

  useEffect(()=>{
    if(selectedPlan?.officeId!==activeId||selectedPlan.metroMethod!=="segmented")return;
    const current=visiblePlans(result?.plans);
    const next=current.find(plan=>plan.id===selectedPlan.id)??current.find(plan=>plan.metroMethod==="segmented")??null;
    if(next!==selectedPlan)setSelectedPlan(next);
  },[result,activeId,selectedPlan]);

  useEffect(()=>{
    if(preferencesInitialized.current)return;
    preferencesInitialized.current=true;
    try {
      const preferences=readPreferences(localStorage.getItem(PREFERENCES_KEY));
      setActiveId(preferences.officeId);setLayers(preferences.layers);
      setNeedsOffice(localStorage.getItem(OFFICE_SELECTED_KEY)!=="1");
    } catch {setNeedsOffice(true);}
    setStorageReady(true);
  },[]);

  useEffect(()=>{
    if(!storageReady)return;
    try {localStorage.setItem(PREFERENCES_KEY,JSON.stringify({version:1,officeId:activeId,layers}));}
    catch {setStorageError("浏览器未能保存设置或地点。");}
  },[storageReady,activeId,layers]);

  useEffect(()=>{
    if(!isMobile)return;
    const viewport=window.visualViewport;
    const update=()=>setMobileHeight(Math.floor(viewport?.height??window.innerHeight));
    update();viewport?.addEventListener("resize",update);window.addEventListener("resize",update);
    return()=>{viewport?.removeEventListener("resize",update);window.removeEventListener("resize",update);};
  },[isMobile]);

  useEffect(()=>{
    const media=window.matchMedia("(max-width: 700px)");
    const update=()=>setIsMobile(media.matches);
    update();media.addEventListener("change",update);
    return()=>media.removeEventListener("change",update);
  },[]);

  const verify=useCallback(async(place:Place,id:string,{resetResults=false,refresh=false}:{resetResults?:boolean;refresh?:boolean}={})=>{
    abort.current?.abort();
    const controller=new AbortController();abort.current=controller;const token=++requestId.current;
    const keep=refresh&&!!results[id]?.plans.length;
    if(resetResults)settled.current.clear();
    settled.current.delete(id);
    setFeedback(previous=>resetResults?{}:{...previous,[id]:{retained:keep}});
    if(!keep){
      setResults(previous=>({...(resetResults?{}:previous),[id]:{officeId:id,plans:[],checked:0,complete:false,errors:[],measuredAt:new Date().toISOString()}}));
      manualPlan.current=false;setSelectedPlan(null);
    }
    setLoading(true);setQueryStage(firstQueryStage(coverage,id,place.location));setError("");setMobileOpen(true);setCurrentOffice(id);
    const fail=(message:string)=>{
      const retained=keep&&!settled.current.has(id);
      if(retained)settled.current.add(id);
      setFeedback(previous=>({...previous,[id]:{message,retained}}));
    };
    try {
      const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(90000)]);
      const response=await fetch("/api/verify",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({location:place.location,name:place.name,poiId:placePoiId(place),officeIds:[id],refresh}),signal});
      if(token!==requestId.current)return;
      if(!response.ok){
        const data=await response.json().catch(()=>null) as {error?:string}|null;
        if(token===requestId.current)fail(userMessage(data?.error,"路线查询暂时不可用"));
        return;
      }
      if(!response.body){fail("未收到路线结果");return;}
      const reader=response.body.getReader(),decoder=new TextDecoder();let pending="",finished=false,reported=false;
      const hydratePreparedPaths=(plan:Plan,preparedPlanId=plan.id)=>{
        const base=Object.values(railRef.current?.plans[plan.officeId]??{}).find(candidate=>candidate.id===preparedPlanId);
        if(!base)return plan;
        return {...plan,legs:plan.legs.map((leg,index)=>{
          const original=base.legs[index-1];
          return original?.mode===leg.mode&&leg.paths.length===0?{...leg,paths:original.paths}:leg;
        })};
      };
      const handle=(event:any)=>{
        if(token!==requestId.current)return;
        if(event.officeId&&event.officeId!==id)return;
        if(keep&&(event.type==="plan"||event.type==="local-search"))return;
        if((event.type==="stage"||event.type==="office-start")&&Object.hasOwn(QUERY_STAGE_LABEL,event.stage))setQueryStage(event.stage as QueryStage);
        if(event.type==="local-search")setResults(previous=>{
          const old=previous[event.officeId];
          return old?{...previous,[event.officeId]:{...old,localSearch:event.localSearch}}:previous;
        });
        if(event.type==="plan"){
          const plan=event.preparedPlanId?hydratePreparedPaths(event.plan,event.preparedPlanId):event.plan as Plan;
          plan.originalReferenceDuration=event.originalTotalDuration;plan.originalReferenceScope=event.originalReferenceScope;
          setResults(previous=>{
            const old=previous[plan.officeId]??{officeId:plan.officeId,plans:[],checked:0,complete:false,errors:[],measuredAt:plan.measuredAt};
            return {...previous,[plan.officeId]:{...old,plans:[...old.plans.filter(candidate=>candidate.id!==plan.id),plan]}};
          });
          if(!manualPlan.current&&plan.qualified&&plan.officeId===activeRef.current)setSelectedPlan(old=>old&&old.officeId===plan.officeId&&old.duration<=plan.duration?old:plan);
        }
        if(event.type==="office-result"){
          const next=event.result as Verification;
          if(next.officeId!==id)return;
          if(keep&&!next.plans.length){
            reported=true;fail(userMessage(next.errors?.[0],"未收到新的路线结果"));return;
          }
          settled.current.add(id);
          setFeedback(previous=>({...previous,[id]:{}}));
          next.plans=next.plans.map(plan=>hydratePreparedPaths(plan));
          setResults(previous=>({...previous,[next.officeId]:next}));
          if(next.officeId===activeRef.current)setSelectedPlan(previous=>manualPlan.current
            ?next.plans.find(plan=>plan.id===previous?.id)??null
            :visiblePlans(next.plans).find(plan=>plan.qualified)??null);
        }
        if(event.type==="error"){reported=true;fail(userMessage(event.message,"核验中断"));}
        if(event.type==="done")finished=true;
      };
      while(true){
        const {done,value}=await reader.read();if(done)break;
        pending+=decoder.decode(value,{stream:true});const lines=pending.split("\n");pending=lines.pop()??"";
        for(const line of lines)if(line.trim())handle(JSON.parse(line));
      }
      pending+=decoder.decode();if(pending.trim())handle(JSON.parse(pending));
      if(!reported&&(!finished||!settled.current.has(id))&&token===requestId.current)fail("核验中断");
    } catch(reason) {
      if(!controller.signal.aborted&&token===requestId.current)fail(requestFailure(reason,"路线查询"));
    } finally {
      if(token===requestId.current){setLoading(false);setCurrentOffice("");}
    }
  },[coverage,results]);

  function choose(place:Place){
    const point={...place,location:place.entrance??place.location};
    setPendingPick(null);setHome(point);setQuery(place.name);setSearchOpen(false);setActiveTool(null);setSearchRequest(null);setSearching(false);searchInput.current?.blur();
    saved.remember(point);
    mobileContent.current?.scrollTo({top:0});
    verify(point,activeId,{resetResults:true});
  }

  useEffect(()=>{
    if(!searchRequest?.remote)return;
    const controller=new AbortController();
    (async()=>{
      try {
        const response=await fetch(`/api/search?q=${encodeURIComponent(searchRequest.query)}`,{signal:AbortSignal.any([controller.signal,AbortSignal.timeout(15000)])});
        const data=await response.json().catch(()=>null) as {error?:string;places?:Place[]}|null;
        if(!response.ok||data?.error||!Array.isArray(data?.places)){
          if(!controller.signal.aborted)setSearchError(userMessage(data?.error,"地点搜索暂时不可用"));
          return;
        }
        if(controller.signal.aborted)return;
        const remotePlaces=data.places??[];
        if(!searchRequest.localCount)setPlaces(remotePlaces);
        else setPlaces(previous=>{
          const merged=new Map(previous.map(place=>[place.id,place]));
          for(const place of remotePlaces)if(!merged.has(place.id))merged.set(place.id,place);
          return [...merged.values()];
        });
      } catch(reason) {
        if(!controller.signal.aborted)setSearchError(requestFailure(reason,"地点搜索"));
      } finally {if(!controller.signal.aborted)setSearching(false);}
    })();
    return()=>controller.abort();
  },[searchRequest]);

  function submitSearch(){
    const value=query.trim();
    setMobileOpen(true);
    if(value.length<2||value.length>80){
      setPlaces([]);setOption(-1);setActiveTool(null);setSearching(false);
      setSearchRequest({query:value,remote:false,localCount:0});setSearchOpen(true);
      setSearchError(value.length<2?"请至少输入 2 个字":"搜索内容不能超过 80 个字");return;
    }
    if(searching)return;
    const local=searchResidences(value);
    const remote=local.length===0;
    mobileContent.current?.scrollTo({top:0});
    setPlaces(local);setOption(-1);setSearching(remote);setSearchError("");setActiveTool(null);setSearchOpen(true);setSearchRequest({query:value,remote,localCount:local.length});
  }

  function searchMore(){
    if(!searchRequest?.localCount||searching)return;
    setSearching(true);setSearchError("");setSearchRequest({...searchRequest,remote:true});
  }

  useEffect(()=>{
    if(option>=0)document.getElementById(`place-option-${option}`)?.scrollIntoView({block:"nearest"});
  },[option]);

  useEffect(()=>{
    if(!pendingPick)return;
    const cancel=(event:KeyboardEvent)=>{if(event.key==="Escape"){setPendingPick(null);setMobileOpen(true);}};
    window.addEventListener("keydown",cancel);
    return()=>window.removeEventListener("keydown",cancel);
  },[pendingPick]);

  function stopVerification(){
    abort.current?.abort();requestId.current++;
    if(feedback[currentOffice]?.retained)settled.current.add(currentOffice);
    setFeedback(previous=>({...previous,[currentOffice]:{...previous[currentOffice],stopped:true}}));
    setLoading(false);setCurrentOffice("");
  }
  function switchOffice(id:string){
    try {localStorage.setItem(OFFICE_SELECTED_KEY,"1");}catch {setStorageError("浏览器未能保存设置或地点。");}
    setNeedsOffice(false);
    setActiveTool(confirmed||isMobile?null:"office");
    setMobileOpen(true);setError("");setPendingPick(null);
    if(id===activeId)return;
    if(loading)stopVerification();
    setActiveId(id);activeRef.current=id;manualPlan.current=false;
    setSelectedPlan(confirmed?visiblePlans(results[id]?.plans).find(plan=>plan.qualified)??null:null);
    if(home&&confirmed&&!settled.current.has(id))verify(home,id);
  }
  function retryVerification(){
    if(home&&confirmed&&!loading)verify(home,activeId,{refresh:true});
  }
  function openMcpSetup(){
    setSearchOpen(false);
    setMcpSetupOpen(true);
  }
  function closeMcpSetup(){
    setMcpSetupOpen(false);
    mcpEntry.current?.focus();
  }
  function reset(){
    abort.current?.abort();requestId.current++;settled.current.clear();
    setLoading(false);setCurrentOffice("");setFeedback({});setPendingPick(null);setHome(null);setResults({});setSelectedPlan(null);
    setQuery("");setPlaces([]);setSearchRequest(null);setSearching(false);setSearchOpen(false);setActiveTool(null);setError("");setSearchError("");searchInput.current?.focus();
  }
  function pick(location:Coord,name?:string,poiId?:string,typeLabel?:string){
    if(!offices.length||(isMobile&&needsOffice)||range.error){setMobileOpen(true);return;}
    if(!withinShenzhen(location)){setError("请选择深圳范围内的位置。");return;}
    if(loading)stopVerification();
    setError("");setPendingPick({location,name:name?.trim().slice(0,120)||"地图选点",poiId:amapPoiId(poiId),typeLabel});setSearchOpen(false);setActiveTool(null);
    if(window.matchMedia("(max-width: 700px)").matches)setMobileOpen(false);
  }
  function confirmPick(){
    if(!pendingPick||!assessMapPick(coverage,activeId,pendingPick.location).allowed)return;
    const {name,location,poiId}=pendingPick;
    choose({id:"map-point",kind:"map",name,address:"",location,poiId});
  }
  const showOptions=searchOpen&&searchRequest?.query===query.trim();
  const localCount=searchRequest?.localCount??0;
  const canSearchMore=localCount>0&&!searching&&(!searchRequest?.remote||!!searchError);
  useEffect(()=>{
    if(showOptions&&searchRequest?.remote&&localCount>0&&!searching&&places.length>localCount){
      document.getElementById(`place-option-${localCount}`)?.scrollIntoView({block:"nearest"});
    }
  },[showOptions,searchRequest,localCount,searching,places.length]);
  useEffect(()=>{
    if(config.error||range.error||rail.error)setMobileOpen(true);
  },[config.error,range.error,rail.error]);
  const activeLoading=loading&&currentOffice===activeId;
  const homeSaved=!!home&&favorites.some(point=>placeKey(point)===placeKey(home));
  const expandedTool=isMobile&&needsOffice?"office":activeTool;
  const contentTool=expandedTool??lastTool;
  useEffect(()=>{if(expandedTool)setLastTool(expandedTool);},[expandedTool]);
  const showAnalysis=!expandedTool&&!showOptions&&confirmed;
  const closeSearchLists=(event:FocusEvent<HTMLElement>)=>{if(!event.currentTarget.contains(event.relatedTarget))setSearchOpen(false);};
  const officeField=(<fieldset className="office-section"><legend className="field-label">{isMobile&&needsOffice?"选择办公工区":"办公工区"}</legend>
            <div className="office-cards">
              {[...offices].sort((a,b)=>officeOrder.indexOf(a.id)-officeOrder.indexOf(b.id)).map(office=>{
                const checked=!(isMobile&&needsOffice)&&activeId===office.id;
                const Indicator=checked?CircleDot:Circle;
                return <label className="office-choice" key={office.id}>
                  <input type="radio" name="office" aria-label={office.name} checked={checked} onChange={()=>switchOffice(office.id)}/>
                  <Indicator size={14} strokeWidth={1.7} aria-hidden="true"/><span className="office-choice-name">{officeNames[office.id]??office.name}</span>
                </label>;
              })}
              {!config.error&&!offices.length&&<span className="office-placeholder" role="status">加载工区…</span>}
            </div>
          </fieldset>);
  const layerField=(<div className="layer-settings">
    <fieldset className="layer-section">
      <legend className="field-label">测距方式</legend>
      <div className="layer-chips">
        {modes.map(mode=><label key={mode} className={`layer-chip ${mode}`}>
          <input type="checkbox" aria-label={`${MODE_LABEL[mode]} ${mode==="walking"?"30":"20"}分钟`} checked={layers[mode]} onChange={event=>setLayers(previous=>({...previous,[mode]:event.target.checked}))}/>
          <span className="layer-check" aria-hidden="true"><Check size={12}/></span><span>{(mode==="walking"?"步行":mode==="bicycling"?"骑行":"地铁")+" "+LIMITS[mode]/60+"分"}</span>
        </label>)}
      </div>
    </fieldset>
    <fieldset className="layer-section">
      <legend className="field-label">切换视图</legend>
      <div className="place-layer-options">
        {[{all:false,label:"仅展示地铁站和小区"},{all:true,label:"展示全部地点"}].map(({all,label})=>{
          const checked=showAllPlaces===all;
          const Indicator=checked?CircleDot:Circle;
          return <label className="office-choice" key={label}>
            <input type="radio" name="place-layer-mode" checked={checked} onChange={()=>setShowAllPlaces(all)}/>
            <Indicator size={14} strokeWidth={1.7} aria-hidden="true"/><span>{label}</span>
          </label>;
        })}
      </div>
    </fieldset>
  </div>);
  const searchField=(<div className={`search-input ${searchOpen?"focused":""}`}>
              <Search size={18} aria-hidden="true"/>
              <input ref={searchInput} id="place-query" value={query} disabled={!offices.length||(isMobile&&needsOffice)} placeholder={config.error?"工区暂不可用":isMobile&&needsOffice?"先选择办公工区":"搜索小区或地址"} aria-label="搜索小区或地址" role="combobox" aria-expanded={showOptions} aria-controls="place-options" aria-activedescendant={showOptions&&option>=0&&places[option]?`place-option-${option}`:undefined} aria-autocomplete="list" aria-invalid={!!searchError&&!!showOptions} aria-describedby={showOptions&&searchError?"search-error":undefined} autoComplete="off" enterKeyHint="search"
                onFocus={()=>{setActiveTool(null);if(isMobile)setMobileOpen(true);if(searchRequest?.query===query.trim())setSearchOpen(true);}}
                onChange={event=>{if(loading)stopVerification();setPendingPick(null);setError("");setQuery(event.target.value);setSearchOpen(false);setActiveTool(null);setSearchRequest(null);setSearching(false);setSearchError("");setOption(-1);}}
                onKeyDown={event=>{
                  if(event.key==="Enter"){
                    if(event.nativeEvent.isComposing||event.keyCode===229)return;event.preventDefault();
                    if(showOptions&&option>=0&&places[option])choose(places[option]);else submitSearch();
                  }
                  if(event.key==="ArrowDown"&&searchRequest?.query===query.trim()&&places.length){event.preventDefault();setSearchOpen(true);setOption(index=>(index+1)%places.length);}
                  if(event.key==="ArrowUp"&&searchRequest?.query===query.trim()&&places.length){event.preventDefault();setSearchOpen(true);setOption(index=>index<0?places.length-1:(index-1+places.length)%places.length);}
                  if(event.key==="Escape"){setSearchOpen(false);setActiveTool(null);setOption(-1);}
                }}/>
              {searching?<LoaderCircle className="spin" size={17} aria-label="正在搜索"/>:query?<button className="icon-button" aria-label="清除地点" onClick={reset}><X size={17}/></button>:null}
            </div>);
  const searchChoices=(<>
    <AnimatedCollapse open={showOptions} className="search-reveal">
            <div className="search-options" id="place-options" role="listbox" aria-label="搜索结果" aria-busy={searching}>
              {places.map((place,index)=><button id={`place-option-${index}`} key={place.id} role="option" aria-selected={option===index} className={option===index?"highlighted":""} onMouseMove={()=>{if(option!==index)setOption(index);}} onMouseDown={event=>event.preventDefault()} onClick={()=>choose(place)}>
                <MapPin size={17} aria-hidden="true"/><span><strong>{place.name}</strong>{place.address&&<small>{place.address}</small>}</span>
              </button>)}
            </div>
            {searching?<p className="search-message" role="status">{localCount?"正在搜索更多…":"正在搜索…"}</p>:searchError?<InlineNotice id="search-error" onAction={searchRequest?.remote?(localCount?searchMore:submitSearch):undefined}>{searchError}</InlineNotice>:searchRequest?.remote&&places.length===localCount?<p className="search-message" role="status">{localCount?"未找到更多地点":"未找到地点"}</p>:null}
            {canSearchMore&&!searchError&&<button type="button" className="text-button search-more" onClick={searchMore}>搜索更多</button>}
            </AnimatedCollapse>
  </>);
  const analysis=(<>
    {showAnalysis&&home&&<div className="selected-home"><span>拖动标记可调整入口</span><div className="selected-home-actions"><button className="icon-button place-save-button" aria-label={homeSaved?"取消收藏地点":"收藏地点"} title={homeSaved?"取消收藏":"收藏地点"} aria-pressed={homeSaved} onClick={()=>saved.favorite(home)}><Star size={16} fill={homeSaved?"currentColor":"none"} aria-hidden="true"/></button>{(loading||(!state?.message&&!state?.stopped&&!result?.errors.length))&&<button className="text-button" onClick={retryVerification} disabled={loading}><RotateCw size={13} aria-hidden="true"/>重新核验</button>}</div></div>}

          {showAnalysis&&home&&<RouteResults key={`${activeId}:${home.id}:${home.location.join(",")}`} result={result} plans={plans} selectedPlan={selectedPlan} loading={activeLoading} queryStage={queryStage} stopped={!!state?.stopped} retained={!!state?.retained} error={state?.message??""} onRetry={retryVerification} onStop={stopVerification} onSelect={plan=>{manualPlan.current=true;setSelectedPlan(selectedPlan?.id===plan.id?null:plan);}}/>}

          {loading&&!activeLoading&&<div className="background-check" role="status"><LoaderCircle size={14} className="spin" aria-hidden="true"/><span>正在查询{QUERY_STAGE_LABEL[queryStage]}方案</span><button className="text-button" onClick={stopVerification}>停止</button></div>}
  </>);
  function toggleTool(tool:PanelTool){
    if(isMobile&&needsOffice&&tool!=="office")return;
    const next=expandedTool===tool&&(!isMobile||mobileOpen)?null:tool;
    if(tool==="residences")setVisitedList(true);
    setPendingPick(null);setSearchOpen(false);setActiveTool(next);searchInput.current?.blur();
    if(isMobile)setMobileOpen(next!==null||!!home||!!config.error||!!range.error||!!rail.error);
    mobileContent.current?.scrollTo({top:0});
  }
  const toolEntries=(<div className="query-tools" role="group" aria-label="地图功能">{panelTools.map(({id,label,icon:Icon})=><button key={id} id={`query-tool-${id}`} className={expandedTool===id?"is-active":""} aria-expanded={expandedTool===id&&(!isMobile||mobileOpen)} aria-controls="query-tool-content" disabled={isMobile&&needsOffice&&id!=="office"} onClick={()=>toggleTool(id)}><Icon size={15} aria-hidden="true"/>{label}</button>)}</div>);
  const toolContent=(<AnimatedCollapse open={!!expandedTool} id="query-tool-content" className="query-tool-reveal"><div className="query-tool-panel" data-tool={contentTool??undefined} role={contentTool?"region":undefined} aria-labelledby={contentTool?`query-tool-${contentTool}`:undefined}>
    {contentTool==="office"&&!config.error&&officeField}
    {visitedList&&<div className="residence-slot" hidden={contentTool!=="residences"}><ResidenceList key={activeId} coverage={coverage} officeId={activeId} officeLocation={offices.find(office=>office.id===activeId)?.entrance} onPick={pick}/></div>}
    {contentTool==="layers"&&layerField}
    {contentTool==="history"&&<SavedPlaces recent={recentPlaces} favorites={favorites} view={savedView??(!recentPlaces.length&&favorites.length?"favorites":"recent")} onView={setSavedView} onChoose={choose} onFavorite={saved.favorite} onClearRecent={()=>{setSavedView("recent");setCleared(recentPlaces);saved.clear();}}/>}
    {contentTool==="rules"&&<div className="tool-rules">
      <div className="tool-limits">{modes.map(mode=><div className={mode} key={mode}><span><ModeIcon mode={mode} size={14}/>{mode==="walking"?"步行":mode==="bicycling"?"自行车":"地铁"}</span><strong>{LIMITS[mode]/60}<small>分内</small></strong></div>)}</div>
      <ul className="tool-rule-list">
        <li><MapPin size={15} aria-hidden="true"/><div><h3>起终点</h3><p>小区门口 ↔ 办公地点</p><p>任一方向达标即可</p></div></li>
        <li><ListOrdered size={15} aria-hidden="true"/><div><h3>查询顺序</h3><p>步行／骑行 → 完整地铁 → 分段地铁</p><p>步行或骑行达标后结束该方向的查询</p><p>地铁 {METRO_DRILL_DOWN_FROM/60}～{LIMITS.metro/60} 分仍会继续比较</p></div></li>
        <li><TrainFront size={15} aria-hidden="true"/><div><h3>完整地铁</h3><p>取高德完整路线的总时长</p></div></li>
        <li><Route size={15} aria-hidden="true"/><div><h3>分段地铁</h3><p>进站接驳＋地铁＋出站接驳</p><p>接驳可步行或骑行</p><p>地铁段只计乘车和站内换乘</p></div></li>
        <li><Timer size={15} aria-hidden="true"/><div><h3>时长取整</h3><p>满 {ROUND_UP_SECONDS} 秒进 1 分，不足则舍去</p><p>每段至少 1 分，先取整再相加</p></div></li>
      </ul>
    </div>}
    {contentTool==="guide"&&<div className="tool-guide">
      <ol className="guide-steps" role="list">
        <li><button type="button" className="guide-step guide-step-link" aria-controls="query-tool-content" onClick={()=>{toggleTool("office");document.getElementById("query-tool-office")?.focus({preventScroll:true});}}><span className="guide-step-number" aria-hidden="true">1</span><strong>选择工区</strong><ChevronRight size={15} aria-hidden="true"/></button></li>
        <li className="guide-step"><span className="guide-step-number" aria-hidden="true">2</span><div><h3>查地点</h3><p>输入小区名或地址，按 Enter 搜索。</p><p>也可在地图上选小区门口，再点「确认地点」。</p></div></li>
        <li className="guide-step"><span className="guide-step-number" aria-hidden="true">3</span><div><h3>看方案</h3><p>先看是否符合时限，再看通勤用时。</p><p>展开分段地铁方案，查看各段用时。</p></div></li>
        <li className="guide-step"><span className="guide-step-number" aria-hidden="true">4</span><div><h3>上高德截图</h3><p>点「上高德看路线」。</p><p>手机直接打开高德，电脑用手机扫码。</p><p>核对路线后截图，分段方案每段各截一张。</p></div></li>
      </ol>
      <div className="guide-links"><a href="/guide.html" target="_blank" rel="noopener noreferrer">图文指南</a><a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© OpenStreetMap contributors / ODbL</a></div>
    </div>}
  </div></AnimatedCollapse>);
  function toggleMobilePanel(){
    if(mobileOpen){setSearchOpen(false);setActiveTool(null);searchInput.current?.blur();}
    setMobileOpen(open=>!open);
  }
  const hasBody=!!(expandedTool||showOptions||(showAnalysis&&home)||config.error||range.error||rail.error||storageError||saved.failed||error||(loading&&!activeLoading));
  const queryHeader=(<div className="query-header">
    <div className="query-title-row">
      <h1 className="search-panel-title"><MapPin size={19} aria-hidden="true"/><span>深圳房补地图</span><span className="brand-signature"><span>for</span><span className="brand-badge">Bytedancers</span></span></h1>
      {isMobile&&!needsOffice&&(expandedTool||home||showOptions)&&<button className="icon-button mobile-panel-toggle" title={mobileOpen?"收起选择与结果":"展开选择与结果"} aria-label={mobileOpen?"收起选择与结果":"展开选择与结果"} aria-expanded={mobileOpen} aria-controls="query-panel-content" onClick={toggleMobilePanel}><ChevronDown size={18} aria-hidden="true"/></button>}
    </div>
    <div className="search-section">
      <label className="sr-only" htmlFor="place-query">居住地点</label>
      {searchField}
    </div>
    {toolEntries}
  </div>);
  const queryBody=(<div className={`query-content ${hasBody?"has-content":""}`}>
    {config.error&&<InlineNotice onAction={config.retry}>{config.error}</InlineNotice>}
    {range.error&&<InlineNotice onAction={range.retry}>{range.error}</InlineNotice>}
    {rail.error&&<InlineNotice onAction={rail.retry}>{rail.error}</InlineNotice>}
    {error&&<InlineNotice action="关闭" onAction={()=>setError("")}>{error}</InlineNotice>}
    {storageError&&<InlineNotice>{storageError}</InlineNotice>}
    {saved.failed&&<InlineNotice onAction={saved.retry}>地点仅保留在当前页面，浏览器存储不可用</InlineNotice>}
    {cleared&&contentTool==="history"&&<InlineNotice tone="info" action="撤销" onAction={()=>{saved.restore(cleared);setCleared(null);}}>已清空最近地点</InlineNotice>}
    {toolContent}
    {!(isMobile&&needsOffice)&&searchChoices}
    {!(isMobile&&needsOffice)&&analysis}
  </div>);

  return <main className="atlas-app">
    <McpSetupDialog open={mcpSetupOpen} onClose={closeMcpSetup}/>
    <div className={`workspace ${pendingPick?"is-picking":""} ${confirmed&&!expandedTool&&!showOptions?"has-route":""} ${mobileOpen?"is-panel-open":""}`} style={isMobile&&mobileHeight?{"--mobile-viewport-height":`${mobileHeight}px`} as CSSProperties:undefined}>
      <div className={`panel-columns ${mobileOpen?"is-open":""} ${expandedTool==="residences"&&(!isMobile||mobileOpen)?"is-residence-panel":""}`}>
      <aside id="place-query-panel" className={`side-panel query-stack ${isMobile?"mobile-panel":"search-panel"}`} aria-label="工区、图层与地点查询" onBlur={closeSearchLists}>
        {queryHeader}
        <AnimatedCollapse open={hasBody&&(!isMobile||mobileOpen)} id="query-panel-content" className="query-reveal">
          <div className="query-sheet"><div ref={mobileContent} className={isMobile?"mobile-panel-body":"panel-scroll"}>{queryBody}</div></div>
        </AnimatedCollapse>
      </aside>
      </div>
      <button type="button" ref={mcpEntry} className="side-panel mcp-entry" aria-haspopup="dialog" aria-controls="mcp-setup-dialog" onClick={openMcpSetup}>
        <Plug size={19} aria-hidden="true"/>
        <span className="mcp-entry-title">MCP 接入<span className="mcp-entry-new">New</span></span>
      </button>
      <AtlasMap jsKey={config.value?.jsKey} offices={offices} activeId={activeId} showAll={false} showAllPlaces={showAllPlaces} layers={layers} coverage={coverage} home={confirmed?home:null} plan={confirmed?selectedPlan:null} pendingPick={pendingPick} onPick={pick} onConfirmPick={confirmPick} onCancelPick={()=>{setPendingPick(null);setMobileOpen(true);}} mobileOpen={mobileOpen}/>
    </div>
  </main>;
}
