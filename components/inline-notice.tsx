"use client";
import {AlertCircle,Info} from "lucide-react";
import {Alert} from "./ui/alert";
import type {ReactNode} from "react";

type Props={
  id?:string;
  children:ReactNode;
  onAction?:()=>void;
  action?:string;
  tone?:"error"|"info";
};

export default function InlineNotice({children,onAction,action="重试",tone="error",id}:Props){
  const Icon=tone==="error"?AlertCircle:Info;
  return <Alert id={id} variant="inline" data-tone={tone} role={tone==="error"?"alert":"status"}>
    <Icon aria-hidden="true"/>
    <span className="notice-label">{children}</span>
    {onAction&&<button type="button" className="text-button" onClick={onAction}>{action}</button>}
  </Alert>;
}
