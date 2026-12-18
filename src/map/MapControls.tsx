import type { MapControlsProps } from "../features/contracts";

/**
 * The map's own controls: the zoom buttons, and the two pills that hand the camera back and forth
 * between the story and the reader. The story now runs on the 3D mesh, so the recenter, north,
 * rotate and layer buttons, which moved the hidden MapLibre camera, are gone.
 */
export function MapControls(props: MapControlsProps) {
  return (
    <div className="mc" role="group" aria-label="Map controls">
      <div className="mc-tools">
        <div className="mc-cluster">
          <button type="button" className="mc-btn" onClick={() => props.onZoom(1)} aria-label="Zoom in" title="Zoom in">
            <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M12 5v14M5 12h14" stroke="currentColor" strokeWidth="2" strokeLinecap="round" fill="none" /></svg>
          </button>
          <button type="button" className="mc-btn" onClick={() => props.onZoom(-1)} aria-label="Zoom out" title="Zoom out">
            <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M5 12h14" stroke="currentColor" strokeWidth="2" strokeLinecap="round" fill="none" /></svg>
          </button>
        </div>
      </div>

      {(props.onResumeTour || props.onFreeExplore || props.onBack) && (
        <div className="mc-pills">
          {props.onBack && props.backLabel && (
            <button type="button" className="mc-pill" onClick={props.onBack}>
              <span aria-hidden="true">←</span> {props.backLabel}
            </button>
          )}
          {props.onResumeTour && (
            <button type="button" className="mc-pill mc-pill-lime" onClick={props.onResumeTour}>
              <span aria-hidden="true">↩</span> {props.resumeLabel ?? "Resume tour"}
            </button>
          )}
          {props.onFreeExplore && (
            <button type="button" className="mc-pill" onClick={props.onFreeExplore}>
              <span aria-hidden="true">✥</span> {props.freeExploreLabel ?? "Free explore"}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
