import { describe, expect, it } from "vitest";
import { mayApplyInitialCamera } from "../src/explore/cameraOwnership";

describe("3D camera ownership during startup", () => {
  it("does not let delayed backdrop startup overwrite a selected address", () => {
    expect(mayApplyInitialCamera(true, 9_000_001, false)).toBe(false);
    expect(mayApplyInitialCamera(true, 9_000_001, true)).toBe(false);
  });

  it("still synchronizes an unfocused story and a normal free 3D entry", () => {
    expect(mayApplyInitialCamera(true, null, false)).toBe(true);
    expect(mayApplyInitialCamera(false, null, false)).toBe(true);
    expect(mayApplyInitialCamera(false, 4, true)).toBe(true);
  });
});
