import {useEffect,useState} from "react";
import {SATELLITE_URL} from "../map/style";

// Match the overview's Web Mercator tiles, centered on the sale coordinate.
export function Aerial({lat,lon}:{lat:number;lon:number}){
  const [ready,setReady]=useState(false);
  const [failed,setFailed]=useState(false);
  useEffect(()=>{
    const timeout=setTimeout(()=>setReady(true),190);
    return ()=>clearTimeout(timeout);
  },[]);
  if(!ready||failed)return null;
  const z=19, n=2**z;
  const x=(lon+180)/360*n, y=(1-Math.asinh(Math.tan(lat*Math.PI/180))/Math.PI)/2*n;
  const tiles=[];
  for(let i=Math.floor(x-110/256);i<=Math.floor(x+110/256);i++)
    for(let j=Math.floor(y-58/256);j<=Math.floor(y+58/256);j++)
      tiles.push(<img decoding="async" fetchPriority="low" key={i+","+j} alt="" onError={()=>setFailed(true)}
        style={{position:"absolute",left:110+Math.round((i-x)*256),top:58+Math.round((j-y)*256),width:256,height:256,maxWidth:"none"}}
        src={SATELLITE_URL.replace("{z}",String(z)).replace("{x}",String(i)).replace("{y}",String(j))}/>);
  return <div className="sale-aerial">{tiles}<small>Aerial · Esri / Maxar / Earthstar</small></div>;
}
