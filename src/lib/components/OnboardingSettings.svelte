<script>
	import { enhance } from '$app/forms';
	export let data;
	$: required = data.waivers.filter(w => w.required);
</script>

<div class="stack">
	<form class="panel stack" method="POST" action="?/onboarding" {@attach enhance()}>
		<div>
			<h2 class="subheading">Member onboarding</h2>
			<p class="muted mt-2">When a new Stripe subscription becomes active or starts a trial, MakerPass invites the member to create a password when email delivery is configured.</p>
		</div>
		<div class="grid sm:grid-cols-2 gap-4">
			<label class="field">Front door
				<select name="door" value={data.policy.door_id || ''}>
					<option value="">No automatic assignment</option>
					{#each data.doors as door}
						<option value={door.id}>{door.name}{door.enabled ? '' : ' (disabled)'}</option>
					{/each}
				</select>
			</label>
			<label class="field">Initial safety course
				<select name="course" value={data.policy.course || ''}>
					<option value="">No course selected</option>
					{#each data.courses as course}
						<option value={course.course}>{course.title}</option>
					{/each}
				</select>
			</label>
		</div>
		<p class="muted">Choose a door from Resources and a published course from Learning. Entry requires a password, a valid course certificate and signatures on all required waivers. Machines and other doors stay unassigned.</p>
		<div class="border-y py-4 stack gap-2">
			<h3 class="eyebrow">Required waivers</h3>
			{#each required as waiver}
				<p class="text-sm break-words">{waiver.title} · v{waiver.revision}</p>
			{:else}
				<p class="muted">No required waivers. Automatic entry stays blocked until you publish a required waiver in the Waivers tab.</p>
			{/each}
		</div>
		<label class="flex gap-3 items-start">
			<input type="checkbox" class="mt-1 rounded" name="approval" checked={!!data.policy.approval}/>
			<span><strong>Require manager approval</strong>
				<span class="block muted mt-1">Hold new Stripe members until a manager approves them in Members. They can still sign in, train and sign waivers.</span>
			</span>
		</label>
		<p class="muted">Changes apply to future signups. Existing assignments, pending approvals and bulk imports stay unchanged.</p>
		<button class="action justify-self-start">Save onboarding</button>
	</form>
	<section class="panel stack">
		<h3 class="subheading">Signup connections</h3>
		<div class="row"><span>Stripe subscriptions</span>
			{#if data.stripe_enabled && data.has_stripe_secret_key && data.has_stripe_webhook_secret}
				<span class="tag good">Configured</span>
			{:else}<span class="tag">Configure in Stripe</span>{/if}
		</div>
		<div class="row"><span>Welcome email</span><span class="tag" class:good={data.mail}>{data.mail ? 'Delivery configured' : 'Delivery off'}</span></div>
		{#if !data.mail}<p class="muted">See Welcome email for delivery setup. Staff can also create a private invitation from a member’s profile.</p>{/if}
	</section>
</div>
