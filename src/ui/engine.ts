/**
 * Safari and nearly every browser on an iPhone or iPad are built on WebKit. WebKit writes that it deletes what a site stored
 * after 7 days without use of the site, unless the site was added to the home screen: https://webkit.org/tracking-prevention/
 */
export const clearsAfterAWeek = (agent: string): boolean => agent.includes('AppleWebKit/') && !/Chrom(?:e|ium)\//.test(agent)

/** What an author in such a browser should know, or nothing. */
export const weekNote = (): string => (clearsAfterAWeek(navigator.userAgent) && !matchMedia('(display-mode: standalone)').matches ? 'This browser may clear it after 7 days without a visit. Make a backup today.' : '')
