// robots.txt of the static build.
//
// A static build is rehosted under arbitrary addresses, so the configured
// SEO domain can never match and the static output used to disallow
// everything. That kept search engines and the URL categorisation services
// behind web filters from reading the site, which then had nothing to be
// judged by except its address. The static pages are written for exactly
// those readers, so the static build invites every crawler in and keeps it
// away from the one thing that is not meant for them: the encrypted
// application payload beside each page.
import { PAYLOAD_FILE } from "./pack";

export function staticRobotsTxt(): string {
	return `User-Agent: *\nAllow: /\nDisallow: /*${PAYLOAD_FILE}\n`;
}
