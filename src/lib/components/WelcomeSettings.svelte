<script>
	import { enhance } from '$app/forms';
	export let data;
	const placeholders = '{{name}}, {{account}}, {{events}}';
</script>
<div class="stack">
	<section class="panel stack">
		<div class="row">
			<h2 class="subheading">Email delivery</h2>
			<span class="tag" class:good={data.mail}>{data.gmail.sender ? 'Gmail connected' : data.mail ? 'SMTP configured' : 'Delivery off'}</span>
		</div>
		{#if data.gmail.error}<p class="notice">MakerPass couldn’t read the saved Gmail connection. Check server file permissions or reconnect.</p>{/if}
		{#if data.gmail.sender}
			<p class="muted break-words">Welcome emails, sign-in codes and tickets go out from <strong>{data.gmail.senderName} {data.gmail.sender}</strong>. Tests go only to the connected mailbox, <strong>{data.gmail.mailbox}</strong>.</p>
			<details>
				<summary class="textlink cursor-pointer">Change sender</summary>
				<form method="POST" action="?/gmailSender&tab=welcome" class="stack mt-4" {@attach enhance()}>
					<input type="hidden" name="mailbox" value={data.gmail.mailbox}/>
					<label class="field">Sender name<input name="name" maxlength="100" value={data.gmail.senderName}/></label>
					<label class="field">From address<input type="email" name="address" maxlength="254" value={data.gmail.sender} placeholder={data.gmail.mailbox}/></label>
					<p class="muted">Use a verified <a class="textlink" href="https://support.google.com/mail/answer/22370" target="_blank" rel="noreferrer">Send mail as</a> address from this Gmail account. Gmail may replace an unverified address. Replies go to the sender. Clear the address to use the connected mailbox.</p>
					<button class="action self-start">Save sender</button>
				</form>
			</details>
			<div class="flex flex-wrap gap-3">
				<form method="POST" action="?/testGmail&tab=welcome" {@attach enhance()}>
					<button class="action">Send test to myself</button>
				</form>
				<form method="POST" action="?/disconnectGmail&tab=welcome"
					on:submit={e => !confirm('Remove the Gmail connection from MakerPass? Delivery will stop unless SMTP is configured.') && e.preventDefault()}>
					<button class="secondary">Disconnect Gmail</button>
				</form>
			</div>
			<p class="muted">Disconnecting removes the saved credentials here. You can also revoke access in your <a class="textlink" href="https://myaccount.google.com/connections" target="_blank" rel="noreferrer">Google account</a>.</p>
		{:else}
			<p class="muted">Connect a Gmail or Google Workspace mailbox for welcome emails, sign-in codes and tickets. MakerPass requests your email address and permission to send mail. It can’t read your inbox.</p>
		{/if}
		{#if data.gmail.redirectUri}
			<details>
				<summary class="textlink cursor-pointer">{data.gmail.sender ? 'Reconnect or change mailbox' : 'Set up Gmail'}</summary>
				<form method="POST" action="?/connectGmail&tab=welcome" class="stack mt-4" autocomplete="off">
					<ol class="list-decimal pl-5 space-y-2 muted">
						<li>Choose your project in Google Cloud and <a class="textlink" href="https://console.cloud.google.com/apis/library/gmail.googleapis.com" target="_blank" rel="noreferrer">enable the Gmail API</a>.</li>
						<li>Set up Google Auth Platform branding and audience. Use Internal for an eligible Workspace organization. For an External app in Testing, add the mailbox as a test user. Testing access usually expires after seven days.</li>
						<li>Open <a class="textlink" href="https://console.cloud.google.com/auth/clients" target="_blank" rel="noreferrer">Google Auth Platform → Clients</a>. Create or choose a <strong>Web application</strong> and add this exact authorized redirect URI.</li>
					</ol>
					<label class="field">Authorized redirect URI<input readonly value={data.gmail.redirectUri} on:click={e => e.currentTarget.select()}/></label>
					<label class="field">Client ID<input required name="client_id" maxlength="240" placeholder="…apps.googleusercontent.com"/></label>
					<label class="field">Client secret<input required name="client_secret" maxlength="512" type="password" autocomplete="new-password"/></label>
					<p class="muted">Enter the OAuth client secret here. Keep your Google password private. Choose the sending account on Google’s consent screen. Connecting enables delivery immediately for future signups.</p>
					<button class="action">Connect Gmail</button>
				</form>
			</details>
		{:else}
			<p class="notice">Set ORIGIN to the public HTTPS site address without a trailing slash to connect Gmail.</p>
		{/if}
	</section>
	<form method="POST" action="?/welcome&tab=welcome" {@attach enhance()} class="panel stack">
		<h2 class="subheading">Welcome email</h2>
		<p class="muted">Personalize the subject and message with {placeholders}. MakerPass adds a private, single-use password link at delivery. It expires in 24 hours.</p>
		<label class="field">Subject<input required name="subject" maxlength="160" value={data.template.subject}/></label>
		<label class="field">Message<textarea required name="body" rows="10" maxlength="30000" value={data.template.body}></textarea></label>
		{#if !data.mail && data.template.automatic}<input type="hidden" name="automatic" value="on"/>{/if}
		<label class="field"><input name="automatic" type="checkbox" checked={!!data.template.automatic} disabled={!data.mail}/> Automatically welcome staff-created members</label>
		<p class="muted">New active or trialing Stripe signups always get a welcome when delivery is configured. This checkbox only affects staff-created members.</p>
		<button class="action">Save welcome email</button>
	</form>
	<section class="panel stack">
		<h3 class="eyebrow">Saved preview</h3>
		<strong class="break-words">{data.sample.subject}</strong>
		<p class="muted whitespace-pre-wrap break-words">{data.sample.body}</p>
	</section>
</div>
