/**
 * The folder the app is served from. The app runs from any folder, such as /pullquill/ on GitHub Pages,
 * so nothing may assume the top of the site. Built scripts sit in assets/, one step below it, on the page and in the worker.
 */
const ROOT = import.meta.env.DEV ? '/' : '../'

/** The address of a file from public/. */
export const asset = (file: string): string => new URL(ROOT + file, import.meta.url).href
