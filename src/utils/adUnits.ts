// A-ADS ad units shared by the browser workspace and the settings pages.
// Each slot mounts into a closed shadow root so ad frames stay isolated from
// the app's own frame management, selectors and styles, and only the proxy UI
// hosts them - proxied tabs never do.

const AD_UNIT_HTML = `
    <!-- BEGIN AADS AD UNIT 2465870 -->
    <div id="frame" style="width: 100%;margin: auto;position: relative; z-index: 99998;">
      <iframe data-aa='2465870' src='//acceptable.a-ads.com/2465870/?size=Adaptive'
        title="Advertisement"
        style='border:0; padding:0; width:100%; height:160px; overflow:hidden;display: block;margin: auto'></iframe>
    </div>
    <!-- END AADS AD UNIT 2465870 -->
  `;

const AD_SLOT_STYLE = `
  #frame { width: 100%; min-height: 160px; }
  iframe { display: block; min-width: 0; width: 100%; height: 160px; margin: auto; }
  @media (max-height: 690px) {
    #frame { min-height: 130px; }
    iframe { height: 130px; min-height: 130px; }
  }
`;

/** Mounts every not-yet-mounted `[data-aads-slot]` below `root`. */
export function mountAadsSlots(root: ParentNode = document): number {
	let mounted = 0;
	for (const slot of Array.from(root.querySelectorAll<HTMLElement>('[data-aads-slot]'))) {
		if (slot.dataset.aadsMounted === 'true') continue;
		slot.dataset.aadsMounted = 'true';
		const shadow = slot.attachShadow({ mode: 'closed' });
		shadow.innerHTML = `<style>${AD_SLOT_STYLE}</style>${AD_UNIT_HTML}`;
		mounted++;
	}
	return mounted;
}
