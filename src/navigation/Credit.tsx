import {roadFallback,publicRoads} from "./roads";
export function Credit(){
  if(!roadFallback)return null;
  return <small className="nav-foot">{publicRoads?"If Google routing fails, the public OSRM server receives and logs both coordinates. ":"Fallback routing uses OSRM. "}
    <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap contributors</a> · <a href="https://routing.openstreetmap.de/about.html" target="_blank" rel="noreferrer">OSRM · FOSSGIS</a> · <a href="https://www.openstreetmap.org/fixthemap" target="_blank" rel="noreferrer">Fix the map</a>
  </small>
}
