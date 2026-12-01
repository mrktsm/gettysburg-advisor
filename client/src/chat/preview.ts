/** Local design previews share the same sample conversation and in-memory plan. */
const preview = new URLSearchParams(window.location.search).get('preview');
const path = window.location.pathname.replace(/\/+$/, '');

export const isClassDemo = path === '/demo/class';
export const isReadyClassDemo = isClassDemo && new URLSearchParams(window.location.search).get('scene') === 'ready';

export const isPlannerDemo = path === '/demo/planner' || path === '/demo/planner/drop-zones';
export const isDropAreaPreview = path === '/planner-drop-zones' || path === '/demo/planner/drop-zones';
export const isPlanPreview = preview === 'plan' || isDropAreaPreview || isPlannerDemo;
export const isCoursePreview = preview === 'courses' || isPlanPreview;
/** Design previews stay backend-free by default; opt in to the real advisor to exercise its tools. */
export const usePreviewMock = isCoursePreview && !isPlannerDemo && new URLSearchParams(window.location.search).get('ai') !== 'live';
