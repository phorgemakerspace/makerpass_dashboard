<script>
	import { enhance } from '$app/forms';
	export let data;
	const placeholders = '{{name}}, {{account}}, {{events}}';
</script>
<div class="stack">
	<form method="POST" action="?/welcome&tab=welcome" {@attach enhance()} class="panel stack">
		<h2 class="subheading">Welcome email</h2>
		<p class="muted">Personalize the subject and message with {placeholders}. MakerPass adds a private, single-use password link at delivery. It expires in 24 hours.</p>
		<label class="field">Subject<input required name="subject" maxlength="160" value={data.template.subject}/></label>
		<label class="field">Message<textarea required name="body" rows="10" maxlength="30000" value={data.template.body}></textarea></label>
		{#if !data.mail && data.template.automatic}<input type="hidden" name="automatic" value="on"/>{/if}
		<label class="field"><input name="automatic" type="checkbox" checked={!!data.template.automatic} disabled={!data.mail}/> Automatically welcome staff-created members</label>
		<p class="muted">New active or trialing Stripe signups always get a welcome when delivery is configured. This checkbox only affects staff-created members.</p>
		{#if !data.mail}
			<p class="notice">Delivery is off. Set SMTP_URL, MAIL_FROM and ORIGIN on the server and restart MakerPass. For Gmail, choose Create account link on a member profile.</p>
		{/if}
		<button class="action">Save welcome email</button>
	</form>
	<section class="panel stack">
		<h3 class="eyebrow">Saved preview</h3>
		<strong class="break-words">{data.sample.subject}</strong>
		<p class="muted whitespace-pre-wrap break-words">{data.sample.body}</p>
	</section>
</div>
