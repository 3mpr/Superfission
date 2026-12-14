const APP_LOCALES = new Set(["en_US", "jp"]);

/** Resolve the full Browser Workspace page within the current app package. */
export function browserWorkspaceCloakUrl(currentHref: string): string {
	const current = new URL(currentHref);
	const segments = current.pathname.split("/").filter(Boolean);
	const localeIndex = segments.findIndex((segment) => APP_LOCALES.has(segment));
	const locale = localeIndex >= 0 ? segments[localeIndex] : "en_US";
	const packagePrefix = localeIndex >= 0 ? segments.slice(0, localeIndex) : [];

	current.pathname = `/${[...packagePrefix, locale, "browser"].join("/")}/`;
	current.search = "";
	current.hash = "";
	return current.href;
}

export function escapeHtmlAttribute(value: string): string {
	return value.replace(/[&"<>]/g, (character) => {
		switch (character) {
			case "&": return "&amp;";
			case '"': return "&quot;";
			case "<": return "&lt;";
			default: return "&gt;";
		}
	});
}
