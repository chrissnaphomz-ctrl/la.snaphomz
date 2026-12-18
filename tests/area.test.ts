import {it,expect,vi} from "vitest";
import {readFileSync} from "node:fs";
import {buildChapters} from "../src/story/chapters";
import {footprint,priceGrid,residentsPerKm,population} from "../src/map/area";
import {LIFESTYLES} from "../src/discovery/lifestyle";
import type {Neighborhood} from "../src/types";

const data:Neighborhood=JSON.parse(readFileSync("cities/la/data/torrance.json","utf8"));
it("keeps home-specific choices and removed contextual chapters out of the guided rail",()=>{
  expect(LIFESTYLES.map(item=>item.id)).toEqual(["walkable","parks","grocery","coastal","transit","quiet","city-access","jobs","shopping","dining","services"]);
  const chapters=buildChapters(data);
  expect(chapters.map(c=>c.id).filter(id=>["schools","commute","places","permits"].includes(id))).toEqual([]);
  const homes=chapters.find(c=>c.id==="homes")!;
  expect(homes.labels.length).toBeGreaterThan(1);
  for(const label of homes.labels)expect(data.sales[label.saleIndex!].slice(0,2)).toEqual([label.lon,label.lat]);
});
it("outlines the sales area and counts each sale once",()=>{
  const ring=footprint(data);
  expect(ring.length).toBeGreaterThan(4);
  expect(ring[0]).toEqual(ring.at(-1));
  const cells=priceGrid(data).features;
  expect(cells.reduce((n,c)=>n+c.properties!.n,0)).toBe(data.sales.filter(s=>s[2]>0).length);
});
it("uses median prices rather than sums or means",()=>{
  const sample={...data,sales:[1,4,6,99].map(p=>{const row=[...data.sales[0]];row[2]=p;return row})} as Neighborhood;
  expect(priceGrid(sample).features[0].properties?.value).toBe(5);
});
it("rejects missing populations and zero land",()=>{
  expect(residentsPerKm(null,1)).toBeNull();
  expect(residentsPerKm(22,0)).toBeNull();
  expect(residentsPerKm(0,1000)).toBe(0);
  expect(residentsPerKm(1200,500000)).toBe(2400);
});
it("uses the Census response for density",async()=>{
  vi.stubGlobal("fetch",vi.fn(async()=>({ok:true,json:async()=>({features:[{properties:{POP100:300,AREALAND:500000}}]})})));
  try{expect((await population(data,new AbortController().signal)).features[0].properties?.value).toBe(600)}
  finally{vi.unstubAllGlobals()}
});
it("passes complete place keys to a configured routing server and uses returned geometry",async()=>{
  vi.resetModules();
  vi.doMock("../src/lib/config",()=>({PROPERTY_API:"https://example.invalid",propertyApiAvailable:true,googleAvailable:false,GOOGLE_MAPS_KEY:""}));
  vi.stubGlobal("window",{setTimeout,clearTimeout});
  const origin={lat:33.8,lon:-118.3,label:"home"};
  const target={name:"Park",id:"Park|3381000|-11830000",address:"",lat:33.81,lon:-118.3};
  const line=[[-118.3,33.8],[-118.301,33.805],[-118.3,33.81]];
  vi.stubGlobal("fetch",vi.fn(async()=>({ok:true,json:async()=>({available:true,routes:[{...target,minutes:9,km:1.2,line}]})})));
  try{
    const service=await import("../src/navigation/service");
    const matrix=await service.routeMatrix(origin,[target],"walking");
    expect(matrix.available&&matrix.entries[0].minutes).toBe(9);
    const result=await service.computeRoute(origin,target,"walking");
    expect(result.available&&result.route.line).toEqual(line);
  }finally{vi.unstubAllGlobals();vi.doUnmock("../src/lib/config");vi.resetModules()}
});

it("shows North Hollywood sales on arrival with the focused chapter set",()=>{
  const area:Neighborhood=JSON.parse(readFileSync("cities/la/data/north-hollywood.json","utf8"));
  const chapters=buildChapters(area);
  expect(area.sales.length).toBe(381);
  expect(chapters[0].layers).toEqual(["sales","active"]);
  expect(chapters.map(c=>c.id)).toEqual(["hero","homes","trend","risks","closing"]);
});
it("does not load extruded building geometry in the satellite style",async()=>{
  const {baseStyle}=await import("../src/map/style");
  expect(baseStyle().layers.some(l=>l.type==="fill-extrusion")).toBe(false);
});

it("shows the tilted sales heatmap with trend cards and location context",()=>{
  const prices=buildChapters(data).find(c=>c.id==="trend")!;
  expect(prices.layers).toEqual(["sales"]);
  expect(prices.camera.pitch).toBeGreaterThan(30);
  expect(prices.stats.some(s=>s.series?.length)).toBe(true);
  expect(prices.labels.some(l=>l.title==="Park")).toBe(true);
  expect(prices.headline).toContain("ten years");
});
