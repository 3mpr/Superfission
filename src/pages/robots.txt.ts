import type { APIRoute } from "astro";
import { SEO } from "astro:env/client";
import { staticRobotsTxt } from "../../build/robots";
interface config {
    enabled: boolean;
    domain: string;
}
const SEOConfig: config = JSON.parse(SEO);

// The static build is rehosted under arbitrary addresses, so its robots.txt
// is fixed at build time and lets crawlers read the static pages (see
// build/robots.ts). Server builds keep deciding per request below.
const STATIC_BUILD = process.env.STATIC_BUILD === '1';

const genRobotsTXT = (sitemap: URL) => `
User-Agent: *
Allow: /
User-Agent: *
Disallow: /uv
SiteMap: ${sitemap.href}
`;

const otherDomainTXT = `
User-Agent: *
Disallow: /*
`

export const GET: APIRoute = ({ site, request }) => {
    const url = new URL('sitemap-index.xml', site);
    const host = new URL(request.url).host;
    if (SEOConfig.enabled && host === SEOConfig.domain) {
        return new Response(genRobotsTXT(url));
    }
    if (STATIC_BUILD) {
        return new Response(staticRobotsTxt());
    }
    return new Response(otherDomainTXT);
};
