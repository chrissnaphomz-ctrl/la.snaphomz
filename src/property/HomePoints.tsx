import {useEffect,useRef,useState} from "react";
import type maplibregl from "maplibre-gl";
import {mapAlive,screenPoint} from "../map/MapScene";
import {money} from "../lib/format";
import type {PropertyRecord} from "./types";

// Keep the complete sales layer on the GPU. Only mount a collision-safe set of price labels.
export function HomePoints({map,homes,pick}:{map:maplibregl.Map;homes:PropertyRecord[];pick:(home:PropertyRecord)=>void}){
  const [shown,setShown]=useState<PropertyRecord[]>([]);
  const refs=useRef(new Map<string,HTMLButtonElement>());
  useEffect(()=>{
    if(!mapAlive(map))return;
    const choose=()=>{
      if(!mapAlive(map))return;
      const {clientWidth:w,clientHeight:h}=map.getContainer();
      const compact=w<=900;
      const blocked=[...document.querySelectorAll<HTMLElement>(".story.show .story-left, .story.show .stats, .label.in .label-card")]
        .map(element=>element.getBoundingClientRect());
      const occupied:maplibregl.Point[]=[];
      const next:PropertyRecord[]=[];
      for(let i=0;i<homes.length&&next.length<(compact?5:12);i++){
        const home=homes[i],p=map.project([home.lon,home.lat]);
        if(p.x<62||p.x>w-(compact?65:158)||p.y<192||p.y>h-(compact?290:155))continue;
        if(!compact&&p.x<Math.min(650,w*.48)&&p.y>h-410)continue;
        // Price pills are roughly 100 × 42 px and sit above the coordinate. Keep their whole
        // footprint clear of story copy, stat cards and map callouts rather than merely checking
        // whether the point itself is uncovered.
        const pill={left:p.x-54,right:p.x+54,top:p.y-48,bottom:p.y+4};
        if(blocked.some(rect=>pill.left<rect.right+8&&pill.right>rect.left-8&&pill.top<rect.bottom+8&&pill.bottom>rect.top-8))continue;
        if(occupied.some(q=>Math.abs(p.x-q.x)<94&&Math.abs(p.y-q.y)<54))continue;
        next.push(home);occupied.push(p);
      }
      setShown(next);
    };
    let timer=window.setTimeout(choose,100);
    const schedule=()=>{clearTimeout(timer);timer=window.setTimeout(choose,150)};
    map.on("moveend",schedule);map.on("resize",schedule);
    return ()=>{clearTimeout(timer);map.off("moveend",schedule);map.off("resize",schedule)};
  },[map,homes]);
  useEffect(()=>{
    const draw=()=>{
      if(!mapAlive(map))return;
      for(const h of shown){
        const el=refs.current.get(h.id);if(!el)continue;
        const p=screenPoint(map,[h.lon,h.lat]);
        el.style.transform=`translate(${p.x}px,${p.y}px) translate(-50%,-100%)`;
      }
    };
    draw();map.on("move",draw);
    return ()=>{map.off("move",draw)};
  },[map,shown]);
  return <div className="home-points">{shown.map(h=><button key={h.id}
    data-status={h.status}
    ref={node=>{if(node)refs.current.set(h.id,node);else refs.current.delete(h.id)}}
    onClick={()=>pick(h)} title={`${h.address || "Home"} · ${h.status === "sold" ? "Sold" : "For sale"} · ${money(h.price)} · open 3D view`}
    aria-label={`Open ${h.address||"home"}, ${h.status}, ${money(h.price)}, in 3D`}>
    <span className="home-pill-dot" aria-hidden="true" />
    <span className="home-pill-price">{money(h.price)}</span>
    <span className="home-pill-kind">{h.status === "sold" ? "sold" : "for sale"}</span>
  </button>)}</div>;
}
