# MakerPass

MakerPass is a SvelteKit and SQLite dashboard for a makerspace. Staff manage member records, phone and RFID access to doors and machines, maintenance, Stripe billing, classes, event tickets and newsletter consent.

## Run locally

Use Node 24 and npm. A fresh database prompts for the first administrator. Complete setup privately before exposing the service.

```sh
npm ci
npm test
npm run build
ORIGIN=http://localhost:3000 npm start
```

Open [MakerPass](http://localhost:3000). The production server includes WebSocket readers at `/ws`. The Vite development server (`npm run dev`) runs the dashboard alone. See [the reader API](API.md).

Alternatively, run `docker compose up --build`. Compose stores SQLite in `./data/makerpass.db` and defaults to the same localhost origin. For a deployment, set `ORIGIN` to the exact public HTTPS origin, including any nonstandard port. Forward HTTP and WebSocket upgrades to port 3000. Set `DB_PATH` to choose the SQLite file outside Docker.

## Upgrade an existing installation

1. Back up SQLite before starting the new version. Include WAL data by using SQLite's backup command or stop the app before copying database files.
2. Start against the existing `DB_PATH`. The schema updates on first use. Existing admins sign in again with their current credentials. Their password storage upgrades on successful login.
3. Review any previously disabled Stripe members. The old database did not distinguish manual holds from Stripe deactivations. Both stay on local hold until staff release them.
4. If the device key previously stored in the example client was used, rotate it in Settings and update readers together. Removing a key from source does not remove it from Git history.
5. Check Stripe settings and run **Sync Members**. Legacy links marked **Needs sync** retain their previous access decision until synchronized.

## Member branding

In **Settings → Theme**, choose a member logo and preview the shared navigation and button colors. Select **Save theme** to apply the changes. PNG, JPEG and WebP uploads up to 2 MB and 16 megapixels are resized to fit 720 × 144 pixels and saved as a public WebP image in SQLite. **Remove logo** followed by **Save theme** restores the MakerPass mark. The staff dashboard always uses the MakerPass mark. Learning uses the same member header.

## Manage members

- **Members** supports enrollment before a card is issued. Assign a unique eight-digit hexadecimal card and grant individual resource permissions in the member profile. Clear the card field to unassign it.
- **Hold** blocks new scans. **Release** removes only the local hold. Neither changes a subscription or stops a machine already in use.
- **Archive** keeps the member, card assignment, permissions, and history for restoration. It blocks access and leaves billing unchanged. End active machine sessions first. Clear the old card before assigning it to someone else.
- Synced members need an active or trialing subscription in addition to local approval. Local members do not need Stripe. A scheduled cancellation leaves the subscription in place until its status changes. Monitor webhook delivery, since access checks use the latest saved state. Turning off integration stops updates and keeps that state.
- MakerPass owns names, emails, addresses, RFID assignments, permissions and holds. Stripe seeds contact details on import. Subsequent updates to those details stay local. Matching an existing email requires an explicit link from that profile with the matching Stripe customer ID.

## Stripe

Use a separate database for testing. In **Settings → Stripe**, enable the integration and save the API secret and webhook signing secret. Blank secret fields keep the saved values. Restrict access to the database and backups because they contain credentials and member data.

Configure a [Stripe webhook endpoint](https://docs.stripe.com/webhooks) at `/webhooks/stripe` for customer subscription events, `customer.deleted`, `invoice.paid`, `invoice.payment_failed`, `checkout.session.completed`, `checkout.session.expired` and `charge.refunded`. The endpoint verifies the signature and reads current subscription state. Sync also imports historical subscriptions. Review any email conflicts in the results.

The app assumes one primary membership per customer. Active subscriptions take priority, then trials, then other statuses. The most recently created wins ties. Review the displayed subscription ID if a customer has several plans.

Member profiles support these operations with confirmation.

- [Schedule cancellation or resume renewal](https://docs.stripe.com/billing/subscriptions/cancel) before the period ends.
- [Collect an open subscription invoice](https://docs.stripe.com/api/invoices/pay) using the payment method Stripe has on file.
- [Refund the remaining balance](https://docs.stripe.com/api/refunds/create) of an eligible captured charge. A refund does not change renewal.

The profile shows subscription invoices from the 20 most recent customer invoices. Stripe hosts new signup, payment method changes, custom partial refunds and immediate cancellation. Member history records the submitted operation and its initial result. For pending or unconfirmed results, check Stripe before taking another action.

## Events and classes

1. Set the shop timezone in Settings, then use **Events → New event**. Choose the format, instructor, location, local times, seats and ticket price. Publish and share the public calendar at `/community` or the specific event URL.
2. Each attendee has one seat per email per event. Free registrations get an immediate QR pass. Paid registration uses [Stripe Checkout](https://docs.stripe.com/checkout/fulfillment) for one USD card payment. Staff can issue complimentary tickets to a selected member or a guest. An anonymous guest registration never creates a member or links attendance to a member merely by matching email.
3. Save or print the pass, or send its private link individually. Anyone with that link can present the ticket. Keep pass paths, unsubscribe links and Checkout query parameters out of proxy logs and third-party analytics.
4. Use a phone on the staff roster over HTTPS to scan, paste a code or look up a name. Undo mistaken check-ins on the roster. A separate scanner can call the [check-in API](API.md#ticket-scanner). Export the roster to CSV. **Events** ranks finished events by check-ins and shows attendance relative to registrations.
5. Close registration to stop public sales. Unused free tickets can be voided. Staff can request a full refund of an unused paid ticket. Resolve payments and refund paid seats before cancellation. Notify attendees of cancellations or changes separately.

Checkout holds a seat for about 31 minutes. The verified return and signed webhook both validate the same payment and issue a single pass. Expiration releases the hold. Use **Check payment** on a pending seat if a webhook was missed. Sales reflect face value of issued tickets. Reconcile fees, partial refunds, disputes and pending refunds in Stripe. Test purchase, expiry, refund and re-entry in Stripe test mode before moving paid events. Existing Ticket Tailor events and tickets are separate.

## Member self-service and email

- **Members** has filters for renewals within 30 days and scheduled endings. Members sign in at `/account` to update name and address, see access and subscription status, manage ticket registrations and choose newsletter consent. Staff retain control of member email, cards, permissions and holds.
- For linked customers, enable the [Stripe customer portal](https://docs.stripe.com/customer-management) and configure its permitted actions. Billing requires a unique customer link with a matching email. To offer a restart for lapsed members, set `MEMBERSHIP_PRICE_ID` to the Stripe recurring price ID. Checkout checks for existing subscriptions. Webhooks update the local membership.
- **Manual Gmail** is the default. Use **Create sign-in code** in a member profile and send the generated text only to the address on record. Codes expire in ten minutes and work once. Without SMTP, guests may register directly with an unverified email and should save their pass immediately. Staff can recover the pass from the roster. Verify identity before sharing it.
- **Newsletters** supports drafts and previews. Record explicit requests or use account preferences. Membership and attendance never opt people in. For Gmail, copy the message, export a fresh opted-in CSV, and use only its email column in Bcc. Record unsubscribe replies before the next mailing. Keep the CSV private.
- For automatic delivery set `SMTP_URL` (e.g. `smtps://USER:URL_ENCODED_PASSWORD@smtp.example.org:465`), `MAIL_FROM` and the public `ORIGIN` without a trailing slash. Store secrets outside Git. With mail configured, public registration requires member password or email code sign-in, and online bookings trigger a ticket email. If delivery fails, the ticket remains accessible through My account. Staff can email or resend a ticket from the roster.
- Run `npm start` or Compose to process confirmed newsletters. The production worker rechecks consent for each queued address and includes an unsubscribe link. Review failed or interrupted deliveries before resending. The Vite dev server does not drain the queue.

## Access and integrations

The [access history guide](API.md#access-history) explains the shared decision and reporting rules. The **Access Logs** totals cover the entire filter and the CSV exports the displayed page. Configure reverse proxy client IP forwarding only from trusted proxies so sign-in and guest rate limits can distinguish visitors.

Optional integrations use independent secrets. Generate each separately with `openssl rand -hex 32`. Set `SCANNER_TOKEN` for an external scanner and `DIRECTOR_TOKEN` for aggregate reports. Follow the [executive director setup](agent/README.md) for Codex, ChatGPT and the briefing skill.

## Account setup and sign-in

A signed Stripe subscription or subscription Checkout event triggers a refresh of the customer's subscriptions. When a new member has an active or trialing plan, MakerPass queues one welcome if email delivery is configured. Bulk imports, ordinary renewals, and ticket purchases do not trigger an invitation. If a Stripe email matches an unlinked local record, staff must review and link it, then send a welcome from the member profile.

- Configure Stripe webhooks as above, set `ORIGIN`, `SMTP_URL` and `MAIL_FROM`, and run the production worker via `npm start` or Compose. Enable Stripe's hosted customer portal for self-service billing.
- MakerPass adds a single-use, 24-hour setup link to the welcome at delivery. Treat setup URLs as private and exclude `/account/setup/` paths from request logs. Opening the link does not consume it. Submitting a password activates the same member record and signs the member in.
- Without SMTP or when a link expires, use **Members → member profile → Welcome email → Create account link** and send the personalized message from Gmail only to the address on file. A new link replaces the previous one.
- At `/account`, sign in with a password or choose **Use a one-time code**. Guests can continue to use codes. To recover a password, sign in with a code and choose **Change password** within ten minutes. Setting a password revokes other member sessions. Changing a member's email removes their password and invitations. Issue a new link to the new address.

## Rotating QR access

Run `npm run demo:qr` with Node 24 to try an isolated, loopback-only demonstration at [the simulated displays](http://127.0.0.1:3210/demo). Use a separate browser profile or private window to keep local sign-ins separate. The page shows a temporary member login and two clickable displays. Click a code on the same computer to simulate scanning it. A phone cannot reach a loopback address on a different device. Restarting the demo creates a fresh test database. No ESP32 is needed for the demonstration.

1. Choose **Rotating QR display** in **Resources → Add Resource** or **Edit**. Existing resources keep their mode. A rotating display accepts signed-in members without RFID cards. A printed job label only records manual time.
2. Under **Details**, generate a key and configure the ESP32 using the [display protocol](API.md#rotating-qr-displays). Use a single production Node process with an HTTPS origin reachable from phones. Changes to the resource type or access method clear the pairing. Replace a controller key when the device is idle.
3. Assign permissions in the member profile. Holds, subscription state, required waivers and course requirements apply. A member scans the display, checks the resource name and chooses **Unlock door** or **Start session**. Expired or previously used links require another scan. A live code can still be shared during its 30-second lifetime.
4. The session page shows elapsed time. Open **My account → View or end session** to return later. A stop is only recorded when confirmed by the paired device. The original access-log session owns the usage time for maintenance. No additional manual job entry is needed.
5. A disconnected device cannot confirm a stop. Check the equipment locally, reconnect the controller and reconcile the session. Never rely on the web page as a safety stop.

## Require training for a machine

1. Go to **Resources → Details → Machine training → Require a course**. Choose a published course from the Learning studio. Every listed course is required for new access. Existing machines start with no requirements. A requirement takes effect immediately.
2. Assign the machine to the member through their profile. Training never adds permissions by itself. The portal lists required training for assigned machines. Reader checks use local certification status at the time of the scan.
3. For equivalent in-person instruction, select an assigned member on the machine page or open their member profile. Use **Mark trained** and optionally enter the instructor or a reference. Staff verification applies only to that machine and requirement. The member history records approvals and removals. Removing a staff approval preserves a matching LMS completion.
4. Use **Check QR eligibility** or **Check RFID access** to preview the selected member’s next access decision. This does not log an attempt, start a session or send a command to the reader. An active operator can still end a session after training requirements change.
5. Removing a course requirement clears its manual approvals. For retraining, add the new versioned course ID before removing the previous one. Keep course identifiers stable and do not reuse an ID for different content.

The built-in introduction (`getting-started-v1`) is self-reported and intended for demonstration. Publish appropriate training for real machines.

## Machines without interlocks

Choose **Resources → Add Resource** or edit an existing machine. Select **Printed QR label · job time only**. End any active machine session first. Existing readers remain in RFID mode by default. A printed label cannot unlock or enable anything.

Under **Machine training**, add the required courses just as you would for an RFID machine. All signed-in, non-archived members can report QR jobs without individual RFID permissions. Missing training replaces the form with a course link and is checked again at submission. Choose **Open training** to launch the requested course and **Return to job log** to resume. An LMS completion applies to every machine using that exact course ID. A resource-level staff approval applies only to one machine. Use **Check job logging** to preview the result.

1. Set the correct public HTTPS origin before printing. In machine **Details**, print the label or download the QR image.
2. Add a usage-based maintenance interval. After using the machine, members scan the label with a phone camera, sign in if prompted and enter 1–1,440 minutes with optional notes. Without SMTP, staff provide sign-in codes individually from member profiles.
3. **Recent job reports** shows the last 50 reports. Staff can void mistakes. The shared service calculation combines previous RFID usage with valid job minutes reported since the most recent service for each interval. Manual time is attributed to submission time. Submit before servicing the machine.
4. Job reporting requires a signed-in, non-archived member. Reporting never authorizes the equipment or creates a reader access event. Members with a hold can still report completed work.

## Waivers and welcome messages

Go to **Members → Waivers & welcome** or use the link in Settings.

- Publish your own approved text as an optional waiver first. Members review it in **My account**, check the agreement box and type their name. The saved record includes the version, statement, signer, account email and time. Members and staff can print the signed copy.
- On a member profile, expand an unsigned waiver, record the signer and date, then attach a signed PDF, PNG or JPEG up to 5 MiB or enter the existing record location. Confirm that the document covers the displayed terms. Staff can download the original or void a mistaken completion. Attachments live in SQLite, so protect backups and allow at least 6 MiB request bodies at the proxy. File format checks are basic and do not scan for malware.
- Use the **Unsigned waivers** filter and review outstanding counts before selecting **Require for access**. Each required waiver immediately blocks new RFID and rotating QR access for everyone missing that version. Making a waiver optional removes that condition. Revising a document keeps its history and requests fresh signatures. Retiring it removes it from new signings. A running machine can still end its session.
- Customize the welcome subject and text using `{{name}}`, `{{account}}` and `{{events}}`. Preview the saved message on a profile, copy it for Gmail and mark it sent. With SMTP configured, staff can queue a welcome manually or enable automatic welcomes for staff-created members. New Stripe subscription welcomes run independently of the staff enrollment toggle. Bulk sync and existing members are excluded. The production worker checks the recipient before delivery. Check sending or failed messages before retrying. Welcomes never subscribe members to newsletters.

## Integrated learning

Learning runs in the dashboard process with the same SQLite backup and member session. The sibling LMS is no longer required. Stop the old service and remove its environment variables. The old completion API returns HTTP 410. Existing completions retain their original course IDs and timestamps, without an expiry. Legacy courses other than the introduction remain in certification history. If you used custom external courses, publish replacements and update machine requirements to make them available online.

### Access and course creation

- **Administrator** is the existing dashboard login. Open **Learning → Roles** to grant or remove delegated responsibilities on current member accounts. This does not grant dashboard access. A hold pauses delegated privileges. Archival or email reassignment clears them.
- **Member** is the default. Sign in at `/account`, then open **Learning**. Staff volunteers also sign in here and open **Learning studio**.
- **Content creator** can create, edit, preview and duplicate their own drafts. Only administrators can publish, archive or restore. Published course versions are locked. Duplicate one as a new draft to revise it.
- **Instructor** can see progress, review demonstrations, return feedback, approve and record equivalent training. Instructors cannot certify themselves in the member studio. These roles can be combined.

Use **New course** in the studio. Add modules and lessons, rearrange them with Move up and Move down, and save a draft. Course resources are hosted HTTPS links. Direct images and common MP4, WebM and MOV URLs can display inline. Documents and other video links open separately. Use resources you trust and provide lesson text and captions. Media files are not hosted by MakerPass.

The optional final quiz supports 2–6 choices per question and one correct answer. Grading happens on the server. Members can retry. With **Require instructor approval** enabled, completing the online steps sends the learner to **Instructor reviews**. An instructor can request more practice or approve. Otherwise finishing online issues a certificate immediately. Select **Member view** to test with a separate member sign-in.

### Certification and reports

**Certifications** lists current records, serials and validity. **Record equivalent training** requires evidence and issues a certificate across every linked machine. Administrators can revoke a course certificate with a reason. An independent resource-level sign-off still counts until it expires or staff remove it. Both new sign-offs and course certificates use the course duration (0 means no expiry). Expired or revoked certificates require fresh training or verification. Revocation is not a membership hold. Use a hold to suspend all new RFID and rotating QR access.

Members can print certificates for published courses. **Reports** shows current progress, quiz attempts and latest scores for non-archived members. A new training cycle replaces the prior progress and certificate in the register. Issuance, feedback, revocation and role changes remain in member activity. Dates are shown in UTC.

## Tests

`npm test` uses disposable SQLite databases, simulated Stripe responses and test email delivery. It never connects to payment services or real access hardware. For an integration check, use Stripe test mode, a separate database and a test reader.
