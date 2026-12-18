import {useEffect,useState} from "react";
import type maplibregl from "maplibre-gl";
import type {Neighborhood} from "../types";
import {footprint,population} from "./area";
import {mapAlive} from "./MapScene";

export function AreaLayers({map,data,hero,trend,mode,setMode}:{mode:string;setMode:(mode:string)=>void;map:maplibregl.Map;data:Neighborhood;hero:boolean;trend:boolean}){

  const [status,setStatus]=useState("");
  const [probe,setProbe]=useState("");
  useEffect(()=>{
    if(!mapAlive(map)||(!hero&&!trend))return;
    const abort=new AbortController();
    const id="area-view";
    setStatus("");setProbe("");
    let timeout=0;
    if(hero){
      map.addSource(id,{type:"geojson",data:{type:"Feature",properties:{},geometry:{type:"Polygon",coordinates:[footprint(data)]}}});
      map.addLayer({id,type:"fill",source:id,paint:{"fill-color":"#dcf763","fill-opacity":.07}});
      map.addLayer({id:id+"-edge",type:"line",source:id,paint:{"line-width":3,"line-color":"#dcf763","line-dasharray":[4,2]}});
    }else if(mode==="Population"){
      map.addSource(id,{type:"geojson",data:{type:"FeatureCollection",features:[]}});
      map.addLayer({id,type:"fill",source:id,paint:{"fill-opacity":.68,"fill-outline-color":"#172635","fill-color":["interpolate",["linear"],["get","value"],0,"#233880",1500,"#27bbdc",4000,"#ffdf68",9000,"#ef425c"]}});
      setStatus("Loading 2020 Census block groups…");
      timeout=window.setTimeout(()=>{abort.abort();setStatus("Census request timed out. Switch layers and retry.")},12000);
      population(data,abort.signal).then(result=>{
        if(abort.signal.aborted||!mapAlive(map))return;
        map.getSource<maplibregl.GeoJSONSource>(id)?.setData(result);
        setStatus("2020 Census · residents per km² of land");
      }).catch(()=>{if(!abort.signal.aborted)setStatus("Census data unavailable. Switch layers and retry.")}).finally(()=>clearTimeout(timeout));
    }
    const read=(e:maplibregl.MapMouseEvent)=>{
      if(!mapAlive(map)||map.isMoving()||e.originalEvent.buttons||!map.getLayer(id)||hero)return;
      const p=map.queryRenderedFeatures(e.point,{layers:[id]})[0]?.properties;
      setProbe(!p?"":Number(p.value).toLocaleString()+" people/km²");
    };
    map.on("mousemove",read);
    map.on("click",read);
    return ()=>{
      abort.abort();clearTimeout(timeout);map.off("mousemove",read);map.off("click",read);
      if(!mapAlive(map))return;
      for(const name of [id+"-edge",id])if(map.getLayer(name))map.removeLayer(name);
      if(map.getSource(id))map.removeSource(id);
    };
  },[map,data,hero,trend,mode]);
  if(!trend)return null;
  const prices=mode==="Prices";
  return <div className="legend market-key">
    <span className="legend-item">
      <span className={`swatch ${prices?"market-price-sample":"swatch-heat"}`} style={prices?undefined:{background:"linear-gradient(90deg,#233880,#27bbdc,#ffdf68,#ef425c)"}}/>
      <select aria-label="Market map layer" value={mode} onChange={e=>setMode(e.target.value)}>
        <option value="Prices">Home prices</option>
        <option value="Population">Population</option>
      </select>
    </span>
    <span>{prices?"Closed sale prices · click a badge to open the home in 3D":probe||status}</span>
  </div>;
}
