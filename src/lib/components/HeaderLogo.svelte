<script>
	export let src = null;
</script>

{#if src}
	<img {src} alt="Member portal" class="h-10 sm:h-12 w-auto max-w-[min(15rem,55vw)] object-contain object-left"/>
{:else}
	<svg width="250" height="48" viewBox="0 0 250 48" class="h-6 sm:h-8 w-auto" role="img" aria-label="MakerPass">
		<rect x="4" y="4" width="64" height="40" rx="8" fill="var(--logo-color)"/>
		<circle cx="24" cy="18" r="5" fill="white"/>
		<path d="M16 30 C16 27, 19.5 25, 24 25 C28.5 25, 32 27, 32 30 L32 36 C32 37, 31 38, 30 38 L18 38 C17 38, 16 37, 16 36 Z" fill="white"/>
		<rect x="38" y="16" width="22" height="3" rx="1.5" fill="white"/>
		<rect x="38" y="22" width="22" height="3" rx="1.5" fill="white"/>
		<rect x="38" y="28" width="16" height="3" rx="1.5" fill="white"/>
		<text x="76" y="36" font-family="Arial, sans-serif" font-size="32" font-weight="bold" fill="var(--logo-font-color)">MakerPass</text>
	</svg>
{/if}
