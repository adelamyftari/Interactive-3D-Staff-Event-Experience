import type { ReelView } from "./reel-view";

/** The one reel on the page: the HTML names register here, the scene and the director use them. */
let current: ReelView | null = null;

export const registerReel = (view: ReelView | null) => {
  current = view;
};

export const getReel = () => current;
