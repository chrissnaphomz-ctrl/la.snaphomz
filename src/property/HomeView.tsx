import {useEffect,useRef,useState} from "react";
import {googleMaps} from "../navigation/service";
import {googleAvailable} from "../lib/config";
import type {PropertyRecord} from "./types";
import {money} from "../lib/format";
import {parcelLines,type ParcelLayer} from "../explore/parcels";
import type {RouteSummary} from "../features/contracts";
import {clearNavigationRoute3d,drawNavigationRoute3d} from "../navigation/Route3D";
import "./homeView.css";

type Mesh=HTMLElement & {
  stopCameraAnimation():void;
  flyCameraAround(options:Record<string,unknown>):void|Promise<void>;
  heading:number; range:number; tilt:number; center:{lat:number;lng:number;altitude:number};
};
type ElementCtor<T>=new(options:Record<string,unknown>)=>T;
type Panorama={setPov(p:{heading:number;pitch:number}):void;setVisible(v:boolean):void};
type StreetLib={
  StreetViewPanorama:new(el:HTMLElement,opt:Record<string,unknown>)=>Panorama;
  StreetViewService:new()=>{getPanorama(opts:Record<string,unknown>):Promise<{data:{location:{pano:string;latLng:{lat():number;lng():number}}}}>};
};

export function HomeView({home,route,street,close,switchView,onUnavailable}:{home:PropertyRecord;route?:RouteSummary|null;street:boolean;close:()=>void;switchView:()=>void;onUnavailable?:()=>void}){
  const {lat,lon:lng}=home;
  const dialog=useRef<HTMLDialogElement>(null);
  // Read through a ref so the load effect below does not restart when the parent re-renders.
  const unavailable=useRef(onUnavailable);
  unavailable.current=onUnavailable;
  const host=useRef<HTMLDivElement>(null);
  const mesh=useRef<Mesh|null>(null);
  const meshLib=useRef<Record<string,unknown>|null>(null);
  const routeShapes=useRef<HTMLElement[]>([]);
  const pano=useRef<Panorama|null>(null);
  const [heading,setHeading]=useState(0);
  const [spinning,setSpinning]=useState(false);
  const [status,setStatus]=useState<"loading"|"ready"|"fallback">(!googleAvailable?"fallback":"loading");
  const center={lat,lng,altitude:0};
  const link=street?`https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${lat},${lng}&heading=${heading}`:`https://earth.google.com/web/@${lat},${lng},0a,225d,35y,0h,58t,0r`;
  const stop=()=>{mesh.current?.stopCameraAnimation();setSpinning(false)};
  useEffect(()=>{
    const el=dialog.current!;
    el.showModal();
    const previous=document.body.style.overflow;
    document.body.style.overflow="hidden";
    return ()=>{el.close();document.body.style.overflow=previous};
  },[]);
  useEffect(()=>{
    if(!googleAvailable)return;
    const root=host.current!;
    let alive=true;
    let parcels:ParcelLayer|null=null;
    const fail=()=>{
      if(!alive)return;
      alive=false;
      root.replaceChildren();
      // In 3D (not Street View), a failed load hands the reader to the satellite orbit instead of a dead end.
      if(!street&&unavailable.current){unavailable.current();return;}
      setStatus("fallback");
    };
    const timer=setTimeout(fail,16000);
    const ready=()=>{clearTimeout(timer);if(alive)setStatus("ready")};
    async function start(){
      const api=await googleMaps();
      if(!alive)return;
      if(!api)throw Error();
      if(street){
        const lib=await api.importLibrary("streetView") as unknown as StreetLib;
        const {data}=await new lib.StreetViewService().getPanorama({location:{lat,lng},radius:120,preference:"NEAREST",source:"OUTDOOR"});
        if(!alive||!root.isConnected)return;
        const pos=data.location.latLng;
        const facing=(Math.atan2((lng-pos.lng())*Math.cos(lat*Math.PI/180),lat-pos.lat())*180/Math.PI+360)%360;
        setHeading(Math.round(facing));
        pano.current=new lib.StreetViewPanorama(root,{pano:data.location.pano,pov:{heading:facing,pitch:0},zoom:1,addressControl:false,fullscreenControl:false,linksControl:true,panControl:true,zoomControl:true,motionTracking:false});
        ready();
      }else{
        const lib=await api.importLibrary("maps3d") as unknown as {Map3DElement:ElementCtor<Mesh>;Marker3DElement?:ElementCtor<HTMLElement>;Polyline3DElement?:ElementCtor<HTMLElement>;Polygon3DElement?:ElementCtor<HTMLElement>;AltitudeMode?:Record<string,string>;MapMode:{HYBRID:string}};
        if(!alive||!root.isConnected)return;
        const m=new lib.Map3DElement({center,altitudeMode:"RELATIVE_TO_GROUND",heading:0,tilt:58,range:225,mode:lib.MapMode.HYBRID,gestureHandling:"GREEDY",defaultUIHidden:true});
        mesh.current=m;
        meshLib.current=lib as unknown as Record<string,unknown>;
        m.style.cssText="width:100%;height:100%;display:block";
        m.addEventListener("gmp-error",fail);
        m.addEventListener("gmp-steadychange",e=>{if((e as Event & {isSteady?:boolean}).isSteady!==false)ready()});
        root.append(m);
        if(lib.Polyline3DElement&&lib.AltitudeMode){
          parcels=parcelLines(m,lib as unknown as Record<string,unknown>,()=>alive,()=>undefined);
          parcels.ensure([{lon:lng,lat}]);
        }
        if(lib.Marker3DElement){
          const pin=new lib.Marker3DElement({position:{lat,lng,altitude:4},altitudeMode:"RELATIVE_TO_MESH",label:money(home.price),extruded:true,sizePreserved:true});
          m.append(pin);
        }
      }
    }
    void start().catch(fail);
    return ()=>{alive=false;clearTimeout(timer);parcels?.destroy();clearNavigationRoute3d(routeShapes.current);routeShapes.current=[];mesh.current?.stopCameraAnimation();mesh.current=null;meshLib.current=null;pano.current?.setVisible(false);pano.current=null;root.replaceChildren()};
  },[lat,lng,street,home.price]);
  useEffect(()=>{
    clearNavigationRoute3d(routeShapes.current);routeShapes.current=[];
    if(street||status!=="ready"||!mesh.current||!meshLib.current)return;
    routeShapes.current=drawNavigationRoute3d(mesh.current,meshLib.current,route??null);
    return ()=>{clearNavigationRoute3d(routeShapes.current);routeShapes.current=[]};
  },[route,status,street]);
  return <dialog className="hv" ref={dialog} aria-label={street?"Street View":"Photorealistic 3D"} onCancel={e=>{e.preventDefault();close()}}>
    <header><strong>{home.address||"Selected home"} · {money(home.price)}</strong>
      <button onClick={switchView}>{street?"3D":"Street View"}</button>
      <a href={link} target="_blank" rel="noreferrer">{street?"Google Maps":"Google Earth"} ↗</a>
      <button onClick={close}>Close ×</button>
    </header>
    <main onPointerDown={stop}>
      <div className="hv-host" ref={host} hidden={status==="fallback"}/>
      {status==="loading"&&<p>Loading {street?"panorama":"3D imagery"}…</p>}
      {status==="fallback"&&(street?<iframe title="Nearby Street View" allowFullScreen src={`https://www.google.com/maps/embed?origin=mfe&pb=!6m7!1m6!2m2!1d${lat}!2d${lng}!3f${heading}!4f-0!5f1`}/>:
        <p>{googleAvailable?"3D imagery could not load.":"In-app 3D needs VITE_GOOGLE_MAPS_KEY."} <a href={link} target="_blank" rel="noreferrer">Open this home in Google Earth ↗</a></p>)}
    </main>
    <footer>{street?<><small>Nearby panorama · coverage varies</small>{["North","East","South","West"].map((dir,i)=><button key={dir} onClick={()=>{setHeading(i*90);pano.current?.setPov({heading:i*90,pitch:0})}}>{dir}</button>)}</>:status==="ready"&&<>
      <small>Yellow shading marks the LA County assessor parcel when available.</small>
      <button onClick={()=>{
        const m=mesh.current;if(!m)return;
        if(spinning)return stop();
        setSpinning(true);
        void Promise.resolve(m.flyCameraAround({camera:{center,altitudeMode:"RELATIVE_TO_GROUND",heading:m.heading,tilt:62,range:190},durationMillis:30000,repeatCount:1000})).catch(stop);
      }}>{spinning?"Pause":"Fly around"}</button>
      <button onClick={()=>{stop();const m=mesh.current;if(m){m.center=center;m.range=225;m.heading=0;m.tilt=58}}}>Recenter</button>
      <button onClick={()=>{stop();if(mesh.current)mesh.current.range=Math.max(65,mesh.current.range*.7)}}>Zoom in</button>
      <button onClick={()=>{stop();if(mesh.current)mesh.current.range*=1.4}}>Zoom out</button>
    </>}</footer>
  </dialog>;
}
