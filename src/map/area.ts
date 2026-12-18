import type {Neighborhood} from "../types";
import type {FeatureCollection, Polygon} from "geojson";

type XY = [number,number];
export function footprint(data:Neighborhood): XY[] {
  const points = data.sales.map(([x,y]):XY=>[x,y]).sort(([a,b],[c,d])=>a-c||b-d);
  const side = (list: XY[]) => {
    const out: XY[]=[];
    for(const p of list){
      while(out.length>1){
        const a=out[out.length-2], b=out[out.length-1];
        if((b[0]-a[0])*(p[1]-a[1])>(b[1]-a[1])*(p[0]-a[0]))break;
        out.pop();
      }
      out.push(p);
    }
    return out.slice(0,-1);
  };
  const ring=[...side(points),...side(points.reverse())];
  if(ring.length>=3)return [...ring,ring[0]];
  const [[x,y],[u,v]]=data.bounds;
  return [[x,y],[u,y],[u,v],[x,v],[x,y]];
}

// About 500 metres on each side, adjusted for longitude at this latitude.
export function priceGrid(data:Neighborhood):FeatureCollection<Polygon>{
  const dy=.5/111.32, dx=dy/Math.cos(data.center[1]*Math.PI/180);
  const cells=new Map<string,{x:number;y:number;lonSum:number;latSum:number;prices:number[]}>();
  for(const [lon,lat,price] of data.sales){
    if(!(price>0))continue;
    const x=Math.floor(lon/dx)*dx, y=Math.floor(lat/dy)*dy, key=x+","+y;
    const cell=cells.get(key)??{x,y,lonSum:0,latSum:0,prices:[] as number[]};
    cell.lonSum+=lon;cell.latSum+=lat;
    cell.prices.push(price);cells.set(key,cell);
  }
  return {type:"FeatureCollection",features:[...cells.values()].map(({x,y,prices,lonSum,latSum})=>{
    prices.sort((a,b)=>a-b);
    const n=prices.length;
    const value=(prices[Math.floor(n/2)]+prices[Math.floor((n-1)/2)])/2;
    return {type:"Feature",properties:{value,n,lon:lonSum/n,lat:latSum/n},geometry:{type:"Polygon",coordinates:[[[x,y],[x+dx,y],[x+dx,y+dy],[x,y+dy],[x,y]]]}};
  })};
}

export function residentsPerKm(pop:unknown,land:unknown){
  if(pop==null||!Number.isFinite(Number(pop))||Number(pop)<0||!(Number(land)>0))return null;
  return Math.round(Number(pop)*1e6/Number(land));
}

export async function population(data:Neighborhood,signal:AbortSignal):Promise<FeatureCollection>{
  const params=new URLSearchParams({geometry:data.bounds.flat().join(","),geometryType:"esriGeometryEnvelope",inSR:"4326",outSR:"4326",spatialRel:"esriSpatialRelIntersects",outFields:"POP100,AREALAND",returnGeometry:"true",f:"geojson"});
  const response=await fetch("https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/tigerWMS_Census2020/MapServer/8/query?"+params,{signal});
  if(!response.ok)throw Error();
  const result:FeatureCollection=await response.json();
  const features=result.features.filter(f=>{
    const value=residentsPerKm(f.properties?.POP100,f.properties?.AREALAND);
    if(value===null)return false;
    f.properties={value};return true;
  });
  if(!features.length)throw Error();
  return {type:"FeatureCollection",features};
}
