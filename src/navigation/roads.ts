import type {RouteSummary, RouteTarget} from "../features/contracts";
import type {RouteResult} from "./service";

type Point = {lon:number;lat:number};
const profiles = { driving:"car", walking:"foot", bicycling:"bike" };
const local = typeof location!=="undefined" && ["localhost","127.0.0.1","[::1]"].includes(location.hostname);
// Public demo only on loopback. Deployed builds can supply a compatible multi-profile base.
const configured = import.meta.env.VITE_OSRM_BASE?.trim();
const base = (configured ?? (local ? "https://routing.openstreetmap.de" : "")).replace(/\/+$/,"");
export const roadFallback = Boolean(base);
export const publicRoads = base === "https://routing.openstreetmap.de";

export function validPath(line:unknown):line is [number,number][] {
  return Array.isArray(line) && line.length>2 && line.every(p=>Array.isArray(p)&&p.length>=2&&
    Number.isFinite(p[0])&&Number.isFinite(p[1])&&Math.abs(p[0])<=180&&Math.abs(p[1])<=90);
}

export function routeURL(root:string,from:Point,to:Point,mode:RouteSummary["mode"]){
  if(!root||mode==="transit")return null;
  const pair=(p:Point)=>[p.lon,p.lat].map(n=>n.toFixed(5)).join(",");
  return root+"/routed-"+profiles[mode]+"/route/v1/driving/"+pair(from)+";"+pair(to)+"?overview=full&geometries=geojson&steps=false";
}

const memory = new Map<string,{time:number;route:RouteSummary}>();
let nextStart=0;
export async function roadRoute(from:Point,to:RouteTarget,mode:RouteSummary["mode"],signal:AbortSignal,root=base):Promise<RouteResult>{
  const unavailable={available:false as const,reason:"No road geometry available. Open Google Maps for directions."};
  const url=routeURL(root,from,to,mode);
  if(!url||signal.aborted)return unavailable;
  const hit=memory.get(url);
  if(hit&&Date.now()-hit.time<300000)return {available:true,route:{...hit.route,label:to.name}};
  // Never fan out a list of destinations. Space explicit requests even during rapid mode changes.
  while(nextStart>Date.now()){
    await new Promise(resolve=>setTimeout(resolve,nextStart-Date.now()));
    if(signal.aborted)return unavailable;
  }
  nextStart=Date.now()+1100;
  const controller=new AbortController();
  const abort=()=>controller.abort();
  signal.addEventListener("abort",abort,{once:true});
  const timer=setTimeout(abort,9000);
  try{
    const response=await fetch(url,{signal:controller.signal,credentials:"omit"});
    if(!response.ok)return unavailable;
    const result=await response.json();
    const best=result.routes?.[0];
    if(result.code!=="Ok"||!validPath(best?.geometry?.coordinates)||!Number.isFinite(best.duration)||!Number.isFinite(best.distance)||best.duration<0||best.distance<0)return unavailable;
    const route:RouteSummary={basis:"provider",provider:"OSRM",mode,label:to.name,line:best.geometry.coordinates,
      minutes:Math.max(1,Math.round(best.duration/60)),km:Math.round(best.distance/100)/10,updatedAt:new Date().toISOString()};
    if(memory.size>=32)memory.clear();
    memory.set(url,{time:Date.now(),route});
    return {available:true,route};
  }catch{return unavailable}
  finally{clearTimeout(timer);signal.removeEventListener("abort",abort)}
}
