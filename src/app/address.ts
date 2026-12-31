/**
 * The one spelling of a page's address: single slashes, no index.html, no slash at the end.
 *
 * Web hosting serves the right page for "//work" and "/work/index.html" too, but the router
 * knows only "/work" and would replace the page with "This page does not exist".
 */
export function tidyPath(pathname: string): string {
  const path = pathname
    .replace(/\/{2,}/g, '/')
    .replace(/\/index\.html$/, '/')
    .replace(/(.)\/$/, '$1');
  return path || '/';
}
