"use client";
import {useEffect,useState} from "react";
import type {Office} from "@/lib/commute";
import type {Coverage,RailData} from "@/lib/map-types";
import {jsonResponse,requestFailure} from "@/lib/feedback";

function useResource<T>(path:string,label:string,validate:(data:T)=>boolean){
  const [value,setValue]=useState<T|null>(null);
  const [error,setError]=useState("");
  const [attempt,setAttempt]=useState(0);
  useEffect(()=>{
    const abort=new AbortController();
    const signal=AbortSignal.any([abort.signal,AbortSignal.timeout(15000)]);
    fetch(path,{signal}).then(jsonResponse<T>).then(data=>{
      if(!validate(data))throw new Error("invalid");
      if(!abort.signal.aborted)setValue(data);
    }).catch(reason=>{
      if(!abort.signal.aborted)setError(requestFailure(reason,label));
    });
    return ()=>abort.abort();
  },[path,label,validate,attempt]);
  return {value,error,retry:()=>{setError("");setAttempt(n=>n+1);}};
}

type Config={offices:Office[];jsKey:string};
const validConfig=(data:Config)=>typeof data?.jsKey==="string"&&Array.isArray(data?.offices)&&data.offices.length>0&&
  data.offices.every(o=>o?.id&&Array.isArray(o.entrance)&&o.entrance.length===2);
const validCoverage=(data:Coverage)=>Array.isArray(data?.features)&&!!data.metadata;
const validRail=(data:RailData)=>!!data?.plans;
export function useMapData(){
  const config=useResource("/api/config","工区配置",validConfig);
  const coverage=useResource("/data/coverage-bidirectional.json","通勤范围",validCoverage);
  const rail=useResource("/data/metro-plans.json","地铁线路图",validRail);
  return {config,coverage,rail};
}
