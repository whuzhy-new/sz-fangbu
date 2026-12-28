"use client";
import {useEffect,useMemo,useRef,useState} from "react";
import {ArrowRight,LoaderCircle,LocateFixed,MapPin,Minus,Plus,X} from "lucide-react";
import {distanceMeters,MODE_COLOR,placePoiId,type Coord,type Mode,type Office,type Place,type Plan} from "@/lib/commute";
import type {Coverage,MapPick} from "@/lib/map-types";
import {createCoverageLayer} from "@/lib/coverage-layer";
import {assessCoverage,assessMapPick,coverageFeatures,COVERAGE_EDGE_METERS} from "@/lib/coverage";
import {propertyTypeLabel,residences} from "@/lib/residences";
import stationData from "@/public/data/stations.json";
import InlineNotice from "./inline-notice";
import CoverageResult from "./coverage-result";
declare global{interface Window{AMap:any;_AMapSecurityConfig:{serviceHost:string};}}
let sdk:Promise<void>|null=null;
const BASE_FEATURES=["bg","road","building"];
const STATION_LABEL_ICON={type:"image",image:"/images/metro-marker.svg",size:[16,16],anchor:"center"};
const mapPlaceTypes=new Map<string,string|undefined>([
  ...residences.map(place=>[place.id,propertyTypeLabel(place.kind)] as const),
  ...stationData.stations.map(station=>[station.id,"地铁站"] as const),
]);
function loadSdk(key:string){
  if(window.AMap)return Promise.resolve();
  if(sdk)return sdk;
  sdk=new Promise<void>((resolve,reject)=>{document.getElementById("amap-sdk")?.remove();const script=document.createElement("script");script.id="amap-sdk";script.src=`https://webapi.amap.com/maps?v=2.0&key=${encodeURIComponent(key)}`;script.onload=()=>resolve();script.onerror=()=>{sdk=null;reject(new Error("地图网络连接失败"));};document.head.appendChild(script);});return sdk;
}
export default function AtlasMap({jsKey,offices,activeId,showAll,showAllPlaces,layers,coverage,home,plan,pendingPick,onPick,onConfirmPick,onCancelPick,mobileOpen}:{jsKey?:string;offices:Office[];activeId:string;showAll:boolean;showAllPlaces:boolean;layers:Record<Mode,boolean>;coverage:Coverage|null;home:Place|null;plan:Plan|null;pendingPick:MapPick|null;onPick:(c:Coord,name?:string,poiId?:string,typeLabel?:string)=>void;onConfirmPick:()=>void;onCancelPick:()=>void;mobileOpen:boolean}){
  const container=useRef<HTMLDivElement>(null),map=useRef<any>(null),areas=useRef<any[]>([]),markers=useRef<any[]>([]),lines=useRef<any[]>([]),pin=useRef<any>(null),pick=useRef(onPick);
  const coverageLayer=useRef<ReturnType<typeof createCoverageLayer>|null>(null);
  const allPlaces=useRef(showAllPlaces),pickLabel=useRef(onPick);
  pick.current=onPick;
  allPlaces.current=showAllPlaces;
  const [ready,setReady]=useState(false),[error,setError]=useState(""),[retry,setRetry]=useState(0);
  const [pickPosition,setPickPosition]=useState<{x:number;y:number}|null>(null);
  const active=offices.find(o=>o.id===activeId);
  const pendingLocation=pendingPick?.location??null;
  const pendingAssessment=useMemo(()=>pendingLocation?assessCoverage(coverage,activeId,pendingLocation,COVERAGE_EDGE_METERS):null,[coverage,activeId,pendingLocation]);
  const pendingPermission=useMemo(()=>pendingLocation?assessMapPick(coverage,activeId,pendingLocation):null,[coverage,activeId,pendingLocation]);
  const card=useRef<HTMLDivElement>(null);
  const padding=()=>{
    const panels=document.querySelector(".panel-columns")?.getBoundingClientRect(),canvas=container.current?.getBoundingClientRect();
    // AMap's order is top, bottom, left, right (not CSS shorthand).
    const left=window.innerWidth<=700?24:(panels?.right??696)-(canvas?.left??0)+32;
    if(window.innerWidth<=700){
      const panel=document.querySelector(".query-stack")?.getBoundingClientRect();
      const height=canvas?.height??innerHeight;
      const bottom=pendingLocation?(card.current?.offsetHeight??240)+28:home?100:48;
      const requested=(panel?.bottom??0)-(canvas?.top??0)+52;
      return [Math.max(0,Math.min(requested,height-bottom-60)),bottom,24,pendingLocation?24:72];
    }
    if(pendingLocation){
      const height=canvas?.height??innerHeight;
      const top=(card.current?.offsetHeight??276)+64;
      return [Math.min(top,height-104),48,left,40];
    }
    return [96,56,left,64];
  };
  useEffect(()=>{
    if(jsKey===undefined)return;
    let alive=true,instance:any,clickTimer:ReturnType<typeof setTimeout>|undefined,lastHotspotAt=-Infinity;setReady(false);setError("");
    (async()=>{try{if(!jsKey)throw new Error("地图服务尚未配置");window._AMapSecurityConfig={serviceHost:window.location.origin+"/_AMapService"};await loadSdk(jsKey);if(!alive||!container.current)return;
      instance=new window.AMap.Map(container.current,{zoom:13,center:[113.941,22.518],viewMode:"2D",mapStyle:"amap://styles/whitesmoke",features:[...BASE_FEATURES],labelzIndex:130,resizeEnable:true,showIndoorMap:false,isHotspot:true,zooms:[10,19]});map.current=instance;
      pickLabel.current=(location,name,poiId,typeLabel)=>{
        clearTimeout(clickTimer);lastHotspotAt=performance.now();
        pick.current(location,name,poiId,typeLabel);
      };
      instance.on("complete",()=>{if(alive)setReady(true);});
      instance.on("click",(event:any)=>{
        if(performance.now()-lastHotspotAt<250)return;
        clearTimeout(clickTimer);
        const location:Coord=[event.lnglat.lng,event.lnglat.lat];
        // Named hotspot events take priority over the same background click.
        clickTimer=setTimeout(()=>{if(alive)pick.current(location);},100);
      });
      instance.on("hotspotclick",(event:any)=>{
        if(allPlaces.current)pickLabel.current([event.lnglat.lng,event.lnglat.lat],event.name,event.id,mapPlaceTypes.get(event.id));
      });
    }catch{if(alive)setError(jsKey?"地图加载失败，仍可搜索地点":"地图服务尚未配置");}})();
    return()=>{alive=false;clearTimeout(clickTimer);instance?.destroy();if(map.current===instance)map.current=null;areas.current=[];markers.current=[];lines.current=[];pin.current=null;};
  },[retry,jsKey]);
  useEffect(()=>{
    if(!ready||!map.current)return;
    const m=map.current;
    m.setFeatures(showAllPlaces?[...BASE_FEATURES,"point"]:[...BASE_FEATURES]);
    if(showAllPlaces)return;

    const layer=new window.AMap.LabelsLayer({zIndex:140,collision:true});
    const makeLabel=(name:string,position:Coord,pickPosition:Coord,id:string,station=false)=>{
      const marker=new window.AMap.LabelMarker({
        name,position,rank:station?2:1,
        ...(station?{icon:STATION_LABEL_ICON}:{}),
        text:{content:name,direction:station?"right":"center",offset:station?[3,0]:[0,0],style:{fontSize:12,fontWeight:station?"bold":"normal",
          fillColor:station?"#315b81":"#4f625a",strokeColor:"#fff",strokeWidth:2}},
      });
      marker.on("click",()=>pickLabel.current(pickPosition,name,id,mapPlaceTypes.get(id)));
      return marker;
    };
    const stations=stationData.stations.map(station=>makeLabel(
      `${station.name}站`,station.location as Coord,station.location as Coord,station.id,true,
    ));
    const housingLabels=residences.map(place=>makeLabel(
      place.name,place.location as Coord,(place.entrance??place.location) as Coord,place.id,
    ));
    layer.add([...stations,...housingLabels]);
    m.add(layer);

    return()=>{if(map.current===m)m.remove(layer);};
  },[ready,showAllPlaces]);
  useEffect(()=>{
    if(!ready||!map.current)return;const m=map.current;
    const controller=createCoverageLayer(m,window.AMap);coverageLayer.current=controller;m.addLayer(controller.layer);
    return()=>{
      if(map.current===m)m.removeLayer(controller.layer);
      controller.dispose();if(coverageLayer.current===controller)coverageLayer.current=null;
    };
  },[ready]);
  useEffect(()=>{
    if(!ready||!map.current)return;areas.current=[];
    const features=coverageFeatures(coverage).filter(f=>(showAll||f.properties.officeId===activeId)&&layers[f.properties.mode]);
    for(const f of features){
      const polygons=f.geometry.type==="MultiPolygon"?f.geometry.coordinates:[f.geometry.coordinates];
      // Retain native bounds for fitView without drawing a second, hard-edged overlay.
      for(const path of polygons)areas.current.push(new window.AMap.Polygon({path}));
    }
    coverageLayer.current?.update(features,showAll);
  },[ready,coverage,activeId,showAll,layers]);
  useEffect(()=>{
    if(!ready||!map.current)return;const m=map.current;m.remove(markers.current);markers.current=[];
    for(const office of offices){if(!showAll&&office.id!==activeId)continue;const node=document.createElement("div");node.className="office-map-marker";const dot=document.createElement("span");dot.className="office-map-dot";const icon=new Image(17,17);icon.src="/images/office-marker.svg";icon.alt="";dot.appendChild(icon);const label=document.createElement("span");label.className="office-map-label";label.textContent=office.name;node.appendChild(dot);node.appendChild(label);const marker=new window.AMap.Marker({position:office.entrance,content:node,anchor:"bottom-center",bubble:false,zIndex:110,title:office.name});marker.on("click",()=>pick.current(office.entrance as Coord,office.name,office.poiId,"办公地点"));markers.current.push(marker);}m.add(markers.current);
    if(!home){if(areas.current.length)m.setFitView([...markers.current,...areas.current],false,padding(),14);else if(showAll)m.setFitView(markers.current,false,padding(),14);else if(active)m.setZoomAndCenter(13,active.entrance);}
  },[ready,offices,activeId,showAll,coverage,home]);
  useEffect(()=>{
    if(!ready||!map.current)return;const m=map.current;if(pin.current)m.remove(pin.current);pin.current=null;const location=pendingLocation??home?.location;if(!location)return;
    const node=document.createElement("div");node.className="home-map-marker";const icon=new Image(30,30);icon.src="/images/home-marker.svg";icon.alt="";icon.draggable=false;node.appendChild(icon);
    const marker=new window.AMap.Marker({position:location,content:node,anchor:"bottom-center",draggable:true,zIndex:130,title:"拖动标记微调位置"});
    marker.on("dragend",(e:any)=>{
      const next:Coord=[e.lnglat.lng,e.lnglat.lat];
      if(distanceMeters(location,next)>250){pick.current(next);return;}
      const typeLabel=pendingPick?.typeLabel??(home&&!pendingPick?propertyTypeLabel(home.kind)??mapPlaceTypes.get(placePoiId(home)??""):undefined);
      pick.current(next,pendingPick?.name??home?.name,undefined,typeLabel);
    });
    marker.on("dragging",(e:any)=>{if(pendingLocation){const p=m.lngLatToContainer(e.lnglat);setPickPosition({x:p.x,y:p.y});}});
    m.add(marker);pin.current=marker;m.setFitView([marker],!!pendingLocation,padding(),pendingLocation?Math.max(m.getZoom(),15):15);
  },[ready,home,mobileOpen,pendingLocation,pendingPick]);
  useEffect(()=>{
    if(!ready||!map.current||!pendingLocation){setPickPosition(null);return;}
    const m=map.current;
    const update=()=>{const point=m.lngLatToContainer(pendingLocation);setPickPosition({x:point.x,y:point.y});};
    m.on("mapmove",update);m.on("zoomchange",update);m.on("resize",update);update();
    return()=>{m.off("mapmove",update);m.off("zoomchange",update);m.off("resize",update);};
  },[ready,pendingLocation]);
  useEffect(()=>{
    if(!ready||!map.current)return;const m=map.current;m.remove(lines.current);lines.current=[];if(!plan||pendingLocation)return;
    for(const leg of plan.legs)for(const path of leg.paths){if(path.length>1)lines.current.push(new window.AMap.Polyline({path,strokeColor:MODE_COLOR[leg.mode],strokeWeight:leg.mode==="metro"?6:5,showDir:true,isOutline:true,outlineColor:"white",borderWeight:2,zIndex:85}));}m.add(lines.current);if(lines.current.length)m.setFitView(lines.current,false,padding(),16);
  },[ready,plan,mobileOpen,pendingLocation]);
  // The sheet changes height as the streamed route arrives. Refit only after resizing settles.
  useEffect(()=>{
    const m=map.current;
    const panel=document.querySelector(".query-stack");
    if(!ready||!m||!panel||(!home&&!pendingLocation))return;
    let timer:ReturnType<typeof setTimeout>;
    const observer=new ResizeObserver(()=>{
      clearTimeout(timer);
      timer=setTimeout(()=>{
        if(!pin.current||map.current!==m)return;
        const route=plan&&!pendingLocation?lines.current:[];
        m.setFitView([pin.current,...route],true,padding(),pendingLocation?Math.max(m.getZoom(),15):route.length?16:15);
      },110);
    });
    observer.observe(panel);
    if(card.current)observer.observe(card.current);
    if(container.current)observer.observe(container.current);
    return ()=>{clearTimeout(timer);observer.disconnect();};
  },[ready,home,plan,pendingLocation,mobileOpen,!!pickPosition]);
  function fit(){if(areas.current.length)map.current?.setFitView([...markers.current,...areas.current],false,padding(),14);else if(showAll)map.current?.setFitView(markers.current,false,padding(),14);else if(active)map.current?.setZoomAndCenter(13,active.entrance);}
  return <section className="map-section" aria-label="深圳通勤范围地图"><div className="map-canvas" ref={container}/><div className="map-edge-fade" aria-hidden="true"/>{jsKey!==undefined&&!ready&&!error&&<div className="map-loading"><LoaderCircle size={22} className="spin"/><span>正在加载地图</span></div>}{error&&<div className="map-loading map-failure"><InlineNotice onAction={()=>setRetry(n=>n+1)}>{error}</InlineNotice></div>}
    {ready&&!pendingPick&&<div className="map-tools"><button aria-label="放大地图" onClick={()=>map.current?.zoomIn()}><Plus size={20}/></button><button aria-label="缩小地图" onClick={()=>map.current?.zoomOut()}><Minus size={20}/></button><span/><button aria-label="回到工区" onClick={fit}><LocateFixed size={19}/></button></div>}
    {pendingPick&&<div ref={card} className={`map-pick-confirm ${!pickPosition?"is-docked":""}`} style={pickPosition?{left:"var(--pick-left)",top:"var(--pick-top)","--pick-x":pickPosition.x+"px","--pick-y":pickPosition.y-38+"px"} as React.CSSProperties:undefined} role="region" aria-label="确认地图选点">
      <div className="pick-confirm-heading">
        <MapPin size={18} aria-hidden="true"/>
        <div className="pick-confirm-title">
          <strong>{pendingPick.name}</strong>
          {pendingPick.typeLabel&&<span className="pick-confirm-type">{pendingPick.typeLabel}</span>}
        </div>
        <button className="icon-button" aria-label="取消选点" onClick={onCancelPick}><X size={18}/></button>
      </div>
      <p>{pendingPick.typeLabel==="住宅"||pendingPick.typeLabel==="商住楼"?"可拖动标记调整到小区门口":"可拖动标记微调位置"}</p>
      {pendingAssessment&&<CoverageResult assessment={pendingAssessment} blocked={pendingPermission?.reason==="too-far"} compact/>}
      <button className="confirm-pick-button" disabled={!pendingPermission?.allowed} autoFocus={!!pendingPermission?.allowed} onClick={onConfirmPick}>确认地点<ArrowRight size={16} aria-hidden="true"/></button>
    </div>}
  </section>;
}
