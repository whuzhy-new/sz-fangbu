// Only public, actionable messages belong in the UI. Never echo transport exceptions.
export function userMessage(value:unknown,fallback:string){
  if(typeof value!=="string"||value.length>120||!/[\u4e00-\u9fff]/.test(value)||/[<>{}]/.test(value))return fallback;
  return value.trim().replace(/[，。]请(?:稍后)?重试。?$/,"");
}

export function requestFailure(reason:unknown,service:string){
  if(typeof navigator!=="undefined"&&!navigator.onLine)return "网络连接已中断，请检查网络";
  if(reason instanceof Error && reason.name==="TimeoutError")return service+"超时";
  return service+"暂时不可用";
}

export async function jsonResponse<T>(response:Response):Promise<T>{
  if(!response.ok)throw new Error("http");
  return await response.json() as T;
}
