import {it,expect} from "vitest";
import {readFileSync} from "node:fs";
import {priceGrid} from "../src/map/area";
import {clearPriceHeat,drawPriceHeat,heatColour,priceHeatCells,priceHeatDrawn,PRICE_HEAT_CAP} from "../src/explore/priceGrid3d";
import type {PriceHeatCell} from "../src/explore/priceGrid3d";
import type {Neighborhood} from "../src/types";

const data:Neighborhood=JSON.parse(readFileSync("cities/la/data/glendale.json","utf8"));

const cell=(n:number,value=1000000):PriceHeatCell=>({lon:-118.25,lat:34.14,value,n,half:0.0025});

/** A fake Polygon3DElement plus a map element that records what was appended. */
function harness(){
  const made:Array<Record<string,unknown>>=[];
  const appended:Polygon3D[]=[];
  class Polygon3D{
    options:Record<string,unknown>;
    removed=false;
    constructor(options:Record<string,unknown>){this.options=options;made.push(options)}
    remove(){this.removed=true}
  }
  const map={append:(shape:Polygon3D)=>{appended.push(shape)}} as unknown as HTMLElement;
  return {made,appended,map,lib:{Polygon3DElement:Polygon3D,AltitudeMode:{RELATIVE_TO_MESH:"RELATIVE_TO_MESH"}}};
}

it("maps low, median and high prices to distinct colours on the ramp",()=>{
  const median=1000000;
  const low=heatColour(0.7*median,median);
  const mid=heatColour(median,median);
  const high=heatColour(1.45*median,median);
  expect(new Set([low,mid,high]).size).toBe(3);
  expect(low.slice(0,7)).toBe("#0ea5e9");
  expect(mid.slice(0,7)).toBe("#facc15");
  expect(high.slice(0,7)).toBe("#e11d48");
  // Every colour is translucent, so the mesh still reads through the field.
  // The colour carries alpha so the helper can hand back a fill; the drawn bands set their own.
  for(const colour of [low,mid,high])expect(colour.slice(7)).toMatch(/^[0-9a-f]{2}$/);
  // Prices past the ends clamp to the end colours rather than running off the ramp.
  expect(heatColour(0,median)).toBe(low);
  expect(heatColour(5*median,median)).toBe(high);
  // Halfway between the median and the high stop is neither the median nor the high colour.
  const between=heatColour(1.2*median,median);
  expect(between).not.toBe(mid);
  expect(between).not.toBe(high);
  expect(heatColour(Number.NaN,median)).toBe(heatColour(median,median));
  expect(heatColour(median,0)).toBe(heatColour(median,median));
});

it("reads the cells from the shared grid, with the grid's own footprint",()=>{
  const cells=priceHeatCells(data);
  const features=priceGrid(data).features;
  expect(cells.length).toBe(features.length);
  expect(cells.reduce((n,c)=>n+c.n,0)).toBe(data.sales.filter(s=>s[2]>0).length);
  for(const c of cells){
    expect(Number.isFinite(c.lon)&&Number.isFinite(c.lat)&&Number.isFinite(c.value)).toBe(true);
    expect(c.n).toBeGreaterThan(0);
    expect(c.half).toBeGreaterThan(0);
  }
  // The half width comes from the grid's 500 m cells, not a guess: a square of 2 * half is ~500 m.
  const cell=cells[0];
  const widthMetres=2*cell.half*111320*Math.cos((cell.lat*Math.PI)/180);
  expect(widthMetres).toBeGreaterThan(450);
  expect(widthMetres).toBeLessThan(560);
});

it("skips empty and unusable cells",()=>{
  const empty={...data,sales:[]} as Neighborhood;
  const {map,lib}=harness();
  expect(priceHeatCells(empty)).toEqual([]);
  expect(drawPriceHeat(map,lib,[],1000000).length).toBe(0);
  expect(priceHeatDrawn([]).length).toBe(0);
  // A cell with no sales, or a broken footprint or place, is not drawn.
  expect(priceHeatDrawn([cell(0)])).toEqual([]);
  expect(priceHeatDrawn([{...cell(1),half:0}])).toEqual([]);
  expect(priceHeatDrawn([{...cell(1),value:Number.NaN}])).toEqual([]);
  expect(priceHeatDrawn([{...cell(1),lon:Number.NaN}])).toEqual([]);
});

it("caps the draw at the busiest cells and times it",()=>{
  const many=Array.from({length:PRICE_HEAT_CAP+37},(_,i)=>cell(i+1));
  const drawn=priceHeatDrawn(many);
  expect(drawn.length).toBe(PRICE_HEAT_CAP);
  const counts=drawn.map(c=>c.n).sort((a,b)=>a-b);
  expect(counts[0]).toBe(38);
  expect(counts.at(-1)).toBe(PRICE_HEAT_CAP+37);
  const {map,lib,appended,made}=harness();
  const shapes=drawPriceHeat(map,lib,many,1000000);
  expect(shapes.length).toBe(PRICE_HEAT_CAP*3);
  expect(appended.length).toBe(PRICE_HEAT_CAP*3);
  expect(Number.isFinite(shapes.ms)).toBe(true);
  expect(shapes.ms).toBeGreaterThanOrEqual(0);
  // Each cell is three soft, concentric 12-gons on the mesh, not a hard square or extrusion.
  for(const options of made){
    expect(options.extruded).toBe(false);
    expect(options.drawsOccludedSegments).toBe(false);
    expect(options.altitudeMode).toBe("RELATIVE_TO_MESH");
    expect(options.innerPaths).toBeUndefined();
    expect(["7a","b8","ff"]).toContain(String(options.fillColor).slice(7));
    expect((options.path as unknown[]).length).toBe(12);
  }
});

it("draws a real neighborhood and takes every shape down again",()=>{
  const {map,lib}=harness();
  const cells=priceHeatCells(data);
  const shapes=drawPriceHeat(map,lib,cells,data.market.all.medianPrice);
  expect(shapes.length).toBe(Math.min(cells.length,PRICE_HEAT_CAP)*3);
  clearPriceHeat(shapes);
  for(const shape of shapes)expect((shape as unknown as {removed:boolean}).removed).toBe(true);
});
