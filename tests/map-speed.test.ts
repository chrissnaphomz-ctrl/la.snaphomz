import {expect,it,vi} from "vitest";
import {readFileSync} from "node:fs";
import type maplibregl from "maplibre-gl";
import {addDataLayers,showLayers} from "../src/map/MapScene";
import {overviewStyle,baseStyle} from "../src/map/style";

it("keeps elevation and water labels on the neighborhood map only",()=>{
  expect(Object.keys(overviewStyle().sources)).toEqual(["satellite"]);
  expect(overviewStyle().terrain).toBeUndefined();
  // The story starts flat; relief is switched on later by enableTerrain once a chapter is pitched.
  expect(baseStyle().terrain).toBeUndefined();
  expect(baseStyle().sources.terrain).toBeDefined();
});
it("defers heavy sources until requested and reuses them across chapter changes",()=>{
  const sources=new Set<string>(), layers=new Set<string>();
  const map={
    style:{},
    addSource(id:string){expect(sources.has(id)).toBe(false);sources.add(id)},
    addLayer(layer:{id:string}){layers.add(layer.id)},
    getLayer:(id:string)=>layers.has(id),
    getLayoutProperty:()=>undefined,
    setPaintProperty:vi.fn(),
    setLayoutProperty:vi.fn()
  } as unknown as maplibregl.Map;
  vi.stubGlobal("window",{setTimeout:vi.fn(),clearTimeout:vi.fn()});
  try {
    addDataLayers(map,JSON.parse(readFileSync("cities/la/data/redondo-beach.json","utf8")));
    showLayers(map,["sales","active"]);
    showLayers(map,["sales-heat"]);
    expect([...sources]).toEqual(["sales","active"]);
    expect(layers.has("sales-heat")).toBe(true);
    showLayers(map,["flood","fire","noise"]);
    expect(layers.has("flood-line")).toBe(true);
    showLayers(map,["sales"]);
    showLayers(map,["flood","fire","noise","walk"]);
    expect(sources.size).toBe(6);
  } finally {vi.unstubAllGlobals()}
});
