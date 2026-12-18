import {expect,it,vi,afterEach} from "vitest";
import {roadRoute,routeURL,validPath} from "../src/navigation/roads";
import {navigationRouteEnds} from "../src/navigation/Route3D";
const home={lon:-118.33,lat:33.8};
const place={lon:-118.34,lat:33.81,name:"Market",address:"",id:"1"};
const root="https://example.invalid";
afterEach(()=>vi.unstubAllGlobals());
it("keeps road bends and uses provider distance and duration",async()=>{
  const coordinates=[[-118.33,33.8],[-118.34,33.8],[-118.34,33.81]];
  const mock=vi.fn(async()=>({ok:true,json:async()=>({code:"Ok",routes:[{duration:720,distance:2100,geometry:{coordinates}}]})}));
  vi.stubGlobal("fetch",mock);
  const lookup=()=>roadRoute(home,place,"walking",new AbortController().signal,root);
  expect(await lookup()).toMatchObject({available:true,route:{provider:"OSRM",minutes:12,km:2.1,line:coordinates}});
  await lookup();
  expect(mock).toHaveBeenCalledTimes(1);
});
it("never paints a direct connector or broken path",()=>{
  expect(validPath([[1,1],[2,2]])).toBe(false);
  expect(validPath([[1,1],[2,NaN],[3,4]])).toBe(false);
});
it("uses distinct road profiles and never substitutes driving for transit",()=>{
  for(const [mode,profile] of [["driving","car"],["walking","foot"],["bicycling","bike"]] as const)
    expect(routeURL(root,home,place,mode)).toContain("/routed-"+profile+"/route/v1/driving/-118.33000,33.80000;-118.34000,33.81000?overview=full");
  expect(routeURL(root,home,place,"transit")).toBeNull();
});
it("skips abandoned requests",async()=>{
  const mock=vi.fn();
  vi.stubGlobal("fetch",mock);
  expect(await roadRoute(home,place,"driving",AbortSignal.abort(),root)).toMatchObject({available:false});
  expect(mock).not.toHaveBeenCalled();
});
it("puts an A pointer at the home and a B pointer at the chosen destination",()=>{
  const route={basis:"provider" as const,provider:"OSRM" as const,mode:"walking" as const,label:"Market",minutes:12,km:2.1,updatedAt:null,
    line:[[-118.33,33.8],[-118.34,33.8],[-118.34,33.81]] as [number,number][]};
  expect(navigationRouteEnds(route)).toEqual([
    {kind:"origin",position:{lat:33.8,lng:-118.33,altitude:8},label:"A",detail:"This home"},
    {kind:"target",position:{lat:33.81,lng:-118.34,altitude:8},label:"B",detail:"Market · 12 min"},
  ]);
});
