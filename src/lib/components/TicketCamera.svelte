<script>
	import { onDestroy, tick } from 'svelte';
	export let onCode;
	export let onInvalid = null;
	export let busy = false;
	export let continuous = false;
	let video, stream, starting = false, message = '', generation = 0;

	function stop() {
		generation++;
		stream?.getTracks().forEach(track => track.stop());
		stream = null;
		starting = false;
	}
	onDestroy(stop);

	async function start() {
		starting = true;
		message = '';
		const run = ++generation;
		try {
			const { default: decode } = await import('jsqr');
			if (run !== generation) return;
			const camera = await navigator.mediaDevices.getUserMedia({
				video: { facingMode: { ideal: 'environment' } }, audio: false
			});
			if (run !== generation) {
				camera.getTracks().forEach(track => track.stop());
				return;
			}
			stream = camera;
			stream.getVideoTracks()[0].onended = () => { if (run === generation) stop(); };
			await tick();
			if (run !== generation) return;
			video.srcObject = stream;
			await video.play();
			const canvas = document.createElement('canvas');
			const ctx = canvas.getContext('2d', { willReadFrequently: true });
			let last = '', lastSeen = 0;
			while (generation === run) {
				if (!busy && video.readyState >= 2 && video.videoWidth && video.videoHeight) {
					const scale = Math.min(1, 800 / Math.max(video.videoWidth, video.videoHeight));
					canvas.width = Math.round(video.videoWidth * scale);
					canvas.height = Math.round(video.videoHeight * scale);
					ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
					const frame = ctx.getImageData(0, 0, canvas.width, canvas.height);
					const value = decode(frame.data, frame.width, frame.height)?.data || '';
					// Require a gap before retrying the same ticket. A different ticket is ready immediately.
					if (value && value !== last) {
						last = value;
						if (/^makerpass:[a-f0-9]{32}$/i.test(value)) {
							message = '';
							if (!continuous) stop();
							await onCode(value);
						} else if (onInvalid) {
							onInvalid();
						} else {
							message = 'This QR is not a MakerPass ticket.';
						}
					}
					if (value) lastSeen = performance.now();
					else if (performance.now() - lastSeen > 1500) {
						last = '';
						message = '';
					}
				}
				await new Promise(resolve => setTimeout(resolve, 160));
			}
		} catch {
			if (run !== generation) return;
			stop();
			message = 'Camera unavailable. Allow camera access over HTTPS or enter the ticket code.';
		}
	}
</script>

<svelte:window on:pagehide={stop} />
<svelte:document on:visibilitychange={() => document.hidden && stop()} />
<div class="stack gap-3">
	{#if stream}
		<video class="rounded-xl bg-gray-900 w-full max-h-[40dvh] object-contain" bind:this={video} playsinline muted></video>
	{:else if continuous}
		<div class="rounded-xl bg-gray-900 text-white py-7 flex flex-col items-center gap-3 text-center px-4">
			<svg aria-hidden="true" viewBox="0 0 48 48" class="w-14 h-14" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round">
				<path d="M4 16V5h11M33 5h11v11M44 32v11H33M15 43H4V32M11 24h26"/>
				<path d="M13 13h5v5h-5zM30 13h5v5h-5zM13 30h5v5h-5zM30 30v5h5"/>
			</svg>
			<p class="text-sm">{starting ? 'Starting camera…' : 'Scan tickets one after another'}</p>
		</div>
	{/if}
	{#if message}<p role="alert" class="problem">{message}</p>{/if}
	<button type="button" class={continuous && !starting ? 'action min-h-12' : 'secondary min-h-11'} on:click={() => starting ? stop() : start()}>
		{starting ? 'Stop camera' : continuous ? 'Start camera' : 'Scan QR code'}
	</button>
</div>
