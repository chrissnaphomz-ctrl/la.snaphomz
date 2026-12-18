/**
 * The backdrop may finish its provider startup after an address flight has already selected a
 * home. In that case the home owns the camera; applying the delayed story pose would zoom back out.
 */
export function mayApplyInitialCamera(backdrop: boolean, focusedId: number | null, flying: boolean): boolean {
  return !backdrop || (focusedId === null && !flying);
}
