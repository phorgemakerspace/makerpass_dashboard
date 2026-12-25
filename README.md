# MakerPass

MakerPass is a SvelteKit and SQLite dashboard for a makerspace. Staff manage member records, phone-based QR access to doors and machines, maintenance, Stripe billing, classes, event tickets and email notification preferences.

## Run locally

Use Node 24 and npm. If you use nvm, run `nvm use` from the project root first. SvelteKit 3 requires at least Node 22.17. A fresh database prompts for the first administrator. Complete setup privately before exposing the service.

```sh
npm ci
npm test
npm run build
ORIGIN=http://localhost:3000 npm start
```

Open [MakerPass](http://localhost:3000). The production server includes QR controllers at `/ws`. The Vite development server (`npm run dev`) runs the dashboard alone. See [the controller protocol](API.md).

Alternatively, run `docker compose up --build`. Compose stores SQLite in `./data/makerpass.db` and defaults to the same localhost origin. For a deployment, set `ORIGIN` to the exact public HTTPS origin, including any nonstandard port. Forward HTTP and WebSocket upgrades to port 3000. Set `DB_PATH` to choose the SQLite file outside Docker.

## Upgrade an existing installation

1. End open machine sessions and back up SQLite and the [course uploads directory](#course-file-storage) together before upgrading. Stop the app before copying the files, including any SQLite WAL data.
2. Start against the existing `DB_PATH`. The schema updates on first use. Existing admins sign in again with their current credentials. Their password storage upgrades on successful login.
3. Review any previously disabled Stripe members. The old database did not distinguish manual holds from Stripe deactivations. Both stay on local hold until staff release them.
4. The migration removes card identifiers and the shared reader key. Historical decisions and session durations remain. Former card readers become rotating QR resources and need pairing under **Resources → Details**. Existing QR pairings and printed job labels remain in place.
5. Check Stripe settings, open **Preview sync** and review the results before choosing **Apply sync**. Legacy links marked **Needs sync** retain their previous access decision until synchronized.

## Member branding

In **Settings → Theme**, choose a member logo and preview the shared navigation and button colors. Select **Save theme** to apply the changes. PNG, JPEG and WebP uploads up to 2 MB and 16 megapixels are resized to fit 720 × 144 pixels and saved as a public WebP image in SQLite. **Remove logo** followed by **Save theme** restores the MakerPass mark. The staff dashboard always uses the MakerPass mark. Learning uses the same member header.

## Manage members

- Use **Members** to create local members and assign individual resource permissions. Members sign in on their phones to use rotating displays or printed labels.
- **Hold** blocks new scans. **Release** removes only the local hold. Neither changes a subscription or stops a machine already in use.
- **Archive** keeps the member, permissions, and history for restoration. It blocks access and leaves billing unchanged. End active machine sessions first.
- Synced members need an active or trialing subscription in addition to local approval. Local members do not need Stripe. A scheduled cancellation leaves the subscription in place until its status changes. Monitor webhook delivery, since access checks use the latest saved state. Turning off integration stops updates and keeps that state.
- MakerPass owns names, emails, addresses, permissions and holds. Stripe seeds contact details on import. Subsequent updates to those details stay local. Matching an existing email requires an explicit link from that profile with the matching Stripe customer ID.

## Stripe

Use a separate database for testing. In **Settings → Stripe**, enable the integration and save the API secret and webhook signing secret. Blank secret fields keep the saved values. Restrict access to the database and backups because they contain credentials and member data.

Configure a [Stripe webhook endpoint](https://docs.stripe.com/webhooks) at `/webhooks/stripe` for customer subscription events, `customer.deleted`, `invoice.paid`, `invoice.payment_failed`, `checkout.session.completed`, `checkout.session.expired` and `charge.refunded`. The endpoint verifies the signature and reads current subscription state. The preview defaults to adding only active and trialing customers. Select the history option to also add former or inactive subscribers. Both options update existing links, including cancellations. Apply reads Stripe again, so counts can change. Review email conflicts and link verified matches on their member profiles. Bulk imports don’t start onboarding, grant access or send invitations. Send individual welcomes from the member profile as needed.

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

### Volunteer check-in

1. In **Events**, open a published event or one with registration closed. Under **Volunteer check-in**, enter a name or station and select **Create scanner link**. Make one link per volunteer. Share the link privately or have them scan the invitation QR with their phone. The invitation is displayed once.
2. On their own phone, volunteers open the link and tap **Start camera**. Use a phone-accessible HTTPS site. The loopback demo works on the computer running it. The camera stays open between tickets. Allow the result to appear before presenting the next pass. Use the printed code for manual entry.
3. A green result confirms attendance. For a duplicate, invalid ticket or uncertain network result, have staff check the roster. Only staff can undo check-ins. A volunteer sees the event, totals and a successful attendee’s name. The roster records the scanner number as the check-in source.
4. **Finish check-in** clears access in that tab. Anyone holding the invitation can reopen it until the event ends or staff select **Revoke**. Revoke lost links immediately. The original expiry stays in effect if the event is extended. No employee password or external scanner token is needed.

## Member self-service and email

- **Members** has filters for renewals within 30 days and scheduled endings. Members sign in at `/account` to update name and address, see access and subscription status, and choose email notification preferences. **Events** opens the calendar at `/community`. **My tickets** opens `/community/tickets` for passes, pending payments, free cancellations and attendance history. Staff retain control of member email, permissions and holds.
- For linked customers, enable the [Stripe customer portal](https://docs.stripe.com/customer-management) and configure its permitted actions. Billing requires a unique customer link with a matching email. To offer a restart for lapsed members, set `MEMBERSHIP_PRICE_ID` to the Stripe recurring price ID. Checkout checks for existing subscriptions. Webhooks update the local membership.
- **Manual Gmail** is the default. Use **Create sign-in code** in a member profile and send the generated text only to the address on record. Codes expire in ten minutes and work once. Without email delivery, guests may register directly with an unverified email and should save their pass immediately. Staff can recover the pass from the roster. Verify identity before sharing it.
- **Members → Export lists** downloads the filtered member roster as a CSV for staff. This includes the notification preference and can include people who opted out. Use **Archived** for archived members.
- **Copy for Gmail Bcc** and **Download email CSV** fetch all addresses currently opted in to news, events and classes, including guests, independent of roster filters. Fetch a fresh list before each mailing, use Bcc, keep exports private and tell people how to opt out. Staff can record replies under **Record an email preference request**. Members can change their own preference in **My account**. Membership, attendance and Stripe payments never opt people in.
- MakerPass no longer drafts or sends bulk mail. Historical campaign records remain in existing databases, queued campaigns stay inactive and earlier unsubscribe links still work.
- For Gmail or Workspace, set the public HTTPS `ORIGIN` and open **Settings → Welcome email → Set up Gmail**. Enable the Gmail API in your Google Cloud project. Configure branding and audience, then create a Web application OAuth client using the exact redirect URI displayed in MakerPass. Authorize the sender and send a test to that account. [External apps in Testing](https://developers.google.com/identity/protocols/oauth2#expiration) generally require consent again after seven days. Use Internal where eligible or complete production setup.
- To use a different From and Reply-To address, first [verify the alias in Gmail](https://support.google.com/mail/answer/22370). In **Settings → Welcome email → Change sender**, save the alias and display name. Send a test to the connected mailbox and inspect the From address. The sender stays with that Google account through reauthorization. Disconnecting or switching accounts clears it.
- Gmail uses the [send-only scope](https://developers.google.com/workspace/gmail/api/auth/scopes) plus email identity and takes precedence over SMTP. The single-server consent flow expires in ten minutes. Keep the database directory private and persistent. The adjacent `.env.gmail-<database filename>.json` contains the client secret and refresh token in a mode 0600 file. Protect backups accordingly. Disconnect removes the file. Revoke the grant in Google Account to withdraw authorization at Google.
- For SMTP delivery set `SMTP_URL` (e.g. `smtps://USER:URL_ENCODED_PASSWORD@smtp.example.org:465`), `MAIL_FROM` and the public `ORIGIN` without a trailing slash. Store secrets outside Git. With mail configured, public registration requires member password or email code sign-in, and online bookings trigger a ticket email. If delivery fails, the ticket remains accessible through My tickets. Staff can email or resend a ticket from the roster.

## Access and integrations

The [access history guide](API.md#access-history) explains the shared decision and reporting rules. The **Access Logs** totals cover the entire filter and the CSV exports the displayed page. Configure reverse proxy client IP forwarding only from trusted proxies so sign-in and guest rate limits can distinguish visitors.

Optional integrations use independent secrets. Generate each separately with `openssl rand -hex 32`. Set `SCANNER_TOKEN` for an external scanner, `DIRECTOR_TOKEN` for aggregate reports and `NOTIFICATION_EMAILS_TOKEN` for private access to opted-in email addresses. Follow the [executive director setup](agent/README.md) for Codex, ChatGPT and the briefing skill.

## Member onboarding

1. Create the entrance as a rotating or static QR door and publish your approved safety course in Learning.
2. In **Settings → Waivers**, publish your approved terms and require them for access. This applies to all members. In **Settings → Welcome email**, customize the invitation and check delivery status.
3. In **Settings → Onboarding**, select the front door and course together. Leaving both blank keeps door permissions manual. Optionally enable **Require manager approval**. It defaults to off. These settings are recorded at signup for new Stripe members. Existing assignments and bulk imports are unchanged.
4. The first active or trialing subscription assigns the selected door once. Members see the steps in **My account**. Entry needs a password, a valid course certificate, at least one required waiver and signatures for all current required waivers. Voiding a signature or revoking a certificate blocks the next scan. Removing the last required waiver pauses automatic entry.
5. When approval is required, use **Members → Needs approval → Approve**. Approval leaves local holds, billing checks, permissions, training and waiver requirements in place. Renewals never restore a manually removed assignment.

## Account setup and sign-in

A signed Stripe subscription or subscription Checkout event triggers a refresh of the customer's subscriptions. When a new member has an active or trialing plan, MakerPass queues one welcome if email delivery is configured. Bulk imports, ordinary renewals, and ticket purchases do not trigger an invitation. If a Stripe email matches an unlinked local record, staff must review and link it, then send a welcome from the member profile.

- Configure Stripe webhooks as above, set `ORIGIN`, connect Gmail or configure SMTP, and run the production worker via `npm start` or Compose. Enable Stripe's hosted customer portal for self-service billing.
- MakerPass adds a single-use, 24-hour setup link to the welcome at delivery. Treat setup URLs as private and exclude `/account/setup/` paths from request logs. Opening the link does not consume it. Submitting a password activates the same member record and signs the member in.
- Without email delivery or when a link expires, use **Members → member profile → Welcome email → Create account link** and send the personalized message from Gmail only to the address on file. A new link replaces the previous one.
- At `/account`, sign in with a password or choose **Use a one-time code**. Guests can continue to use codes. To recover a password, sign in with a code and choose **Change password** within ten minutes. Setting a password revokes other member sessions. Changing a member's email removes their password and invitations. Issue a new link to the new address.

## Rotating QR access

Run `npm run demo:qr` with Node 24 to try an isolated, loopback-only demonstration at [the simulated displays](http://127.0.0.1:3210/demo). Use a separate browser profile or private window to keep local sign-ins separate. Choose **Sign in as Sam Lee**, then return to the simulator. Try the entrance, the practice mill or the training lathe, which requires a short course. Click a code on the same computer to simulate scanning it. A phone cannot reach a loopback address on a different device. For the [employee dashboard](http://127.0.0.1:3210/login), use the temporary administrator credentials printed in the interactive terminal when the simulator starts. Restarting the demo creates a fresh test database and new credentials. No ESP32 is needed for the demonstration.

To test onboarding, sign in to the employee dashboard and choose **Settings → Waivers → Require for access** on the practice waiver. Return to the simulator, choose **Simulate Stripe signup**, and open the invitation. The demo uses a sample course and the workshop entrance. No real Stripe request or email is sent.

1. Choose **Rotating QR display** in **Resources → Add Resource** or **Edit**.
2. Under **Details**, generate a key and configure the ESP32 using the [display protocol](API.md#rotating-qr-displays). Use a single production Node process with an HTTPS origin reachable from phones. Changing resource type or switching to job logging only clears the pairing. Switching between controlled modes keeps the key and requires a reconnect. Replace a controller key when the device is idle.
3. Assign permissions in the member profile. Holds, subscription state, required waivers and course requirements apply. Opening the scan in the foreground automatically requests a door unlock or starts a machine session for an eligible member. Sign-in can resume a live scan. The phone links to any required waivers and courses. Scan again after completing them. Use a modern browser with JavaScript and Fetch Metadata headers. Expired or previously used links require another scan. A live code can still be shared during its 30-second lifetime.
4. The session page shows elapsed time. Open **My account → View or end session** to return later. A stop is only recorded when confirmed by the paired device. The original access-log session owns the usage time for maintenance. No additional manual job entry is needed.
5. A disconnected device cannot confirm a stop. Check the equipment locally, reconnect the controller and reconcile the session. Never rely on the web page as a safety stop.

## Static QR access

Choose **Resources → Add Resource** or **Edit → Static QR label**. Under **Details**, print the label or download the QR image. Its only contents are the site address and `/use/<resource_id>`. Existing `/job/` labels remain usable. The same printed label can follow a change in static actions.

| Resource | Label action | Controller |
| --- | --- | --- |
| Door | Unlock with one tap | Paired relay |
| Machine | Start and end sessions | Paired interlock |
| Machine | Log job time only | None |
| Machine | Sessions and manual job logging | Paired interlock |

For controlled resources, pair under **Details**, grant permissions and configure training and waivers as usual. Opening the label or returning from sign-in never activates equipment. **Unlock** or **Start session** requests a single-use 45-second challenge. The controller must acknowledge the command. With both machine actions enabled, session minutes count automatically. Use **Log job time** for other work only. That form checks the same eligibility rules and is unavailable during an active session.

**A saved link works remotely.** A challenge prevents replay of an individual command. An eligible member with a copy can always request a fresh one. Use a rotating display or an independent local presence check where necessary. See the [controller integration](API.md#static-qr-labels) before connecting hardware. In the demo, try **Side entrance**, **Practice drill press** and **Job log only**.

## Require training for a machine

1. Go to **Resources → Details → Machine training → Require a course**. Choose a published course from the Learning studio. Every listed course is required for new access. Existing machines start with no requirements. A requirement takes effect immediately.
2. Assign the machine to the member through their profile. Training never adds permissions by itself. The portal lists required training for assigned machines. QR checks use local certification status at the time of the scan.
3. For equivalent in-person instruction, select an assigned member on the machine page or open their member profile. Use **Mark trained** and optionally enter the instructor or a reference. Staff verification applies only to that machine and requirement. The member history records approvals and removals. Removing a staff approval preserves a matching LMS completion.
4. Use **Check QR eligibility** to preview the selected member’s next access decision. This does not log an attempt, start a session or send a command to the controller. An active operator can still end a session after training requirements change.
5. Removing a course requirement clears its manual approvals. To require retraining for a course across all linked machines, use **Require recertification** when publishing changes. Duplicate the course if it should have a separate ID and assignments.

The built-in introduction (`getting-started-v1`) is self-reported and intended for demonstration. Publish appropriate training for real machines.

## Machines without interlocks

Choose **Resources → Add Resource** or edit an existing machine. Select **Static QR label → Log job time only**. End any active machine session first. This mode cannot activate equipment.

Under **Machine training**, add the required courses just as you would for a rotating display. All signed-in, non-archived members can report QR jobs without individual machine permissions. Missing training replaces the form with a course link and is checked again at submission. Choose **Open training** to launch the requested course and **Return to job log** to resume. An LMS completion applies to every machine using that exact course ID. A resource-level staff approval applies only to one machine. Use **Check job logging** to preview the result.

1. Set the correct public HTTPS origin before printing. In machine **Details**, print the label or download the QR image.
2. Add a usage-based maintenance interval. Members scan the label, sign in if prompted and enter a run time or slicer estimate. Enter days, hours and minutes as shown by the slicer, or use total hours or total minutes. Leave unused fields blank. Multi-day jobs count once toward maintenance. Notes are optional. Without email delivery, staff provide sign-in codes individually from member profiles.
3. **Recent job reports** shows the last 50 reports. Staff can void mistakes. The shared service calculation combines previous session usage with valid job minutes reported since the most recent service for each interval. Manual time is attributed to submission time. Submit before servicing the machine.
4. Job reporting requires a signed-in, non-archived member. Reporting never authorizes the equipment or creates an access event. Members with a hold can still report completed work.

## Waivers and welcome messages

Use **Settings → Waivers** and **Settings → Welcome email**.

- Publish your own approved text as an optional waiver first. Members review it in **My account**, check the agreement box and type their name. The saved record includes the version, statement, signer, account email and time. Members and staff can print the signed copy.
- On a member profile, expand an unsigned waiver, record the signer and date, then attach a signed PDF, PNG or JPEG up to 5 MiB or enter the existing record location. Confirm that the document covers the displayed terms. Staff can download the original or void a mistaken completion. Attachments live in SQLite, so protect backups and allow at least 6 MiB request bodies at the proxy. File format checks are basic and do not scan for malware.
- Use the **Unsigned waivers** filter and review outstanding counts before selecting **Require for access**. Each required waiver immediately blocks new QR access for everyone missing that version. Making a waiver optional removes that condition. Revising a document keeps its history and requests fresh signatures. Retiring it removes it from new signings. A running machine can still end its session.
- Customize the welcome subject and text using `{{name}}`, `{{account}}` and `{{events}}`. Preview the saved message on a profile, copy it for Gmail and mark it sent. With email delivery configured, staff can queue a welcome manually or enable automatic welcomes for staff-created members. New Stripe subscription welcomes run independently of the staff enrollment toggle. Bulk sync and existing members are excluded. The production worker checks the recipient before delivery. Check sending or failed messages before retrying. Welcomes never opt members into news and event emails.

## Integrated learning

Learning runs in the dashboard process and shares the member session. Back up its uploaded files along with the dashboard database. The sibling LMS is no longer required. Stop the old service and remove its environment variables. The old completion API returns HTTP 410. Existing completions retain their original course IDs and timestamps, without an expiry. Legacy courses other than the introduction remain in certification history. If you used custom external courses, publish replacements and update machine requirements to make them available online.

### Access and course creation

- **Administrator** is the existing dashboard login. Open **Learning → Roles** to grant or remove delegated responsibilities on current member accounts. This does not grant dashboard access. A hold pauses delegated privileges. Archival or email reassignment clears them.
- **Member** is the default. Sign in at `/account`, then open **Learning**. Staff volunteers also sign in here and open **Learning studio**.
- **Content creator** can create, edit, preview and duplicate their own drafts. Only administrators can publish, edit a published course, archive or restore.
- **Instructor** can see progress, review demonstrations, return feedback, approve and record equivalent training. Instructors cannot certify themselves in the member studio. These roles can be combined.

Choose **New course** in the studio. Enter the title, description and certification rules, then use **Course outline** to edit one module or lesson at a time. The arrows reorder items. **Duplicate** copies a module, lesson or question. Change a lesson’s **Module** to move it to the end of another module.

Write the entire page in **Lesson page**. Choose a paragraph style for headings and subheadings. Use the toolbar to format selections, create bulleted or numbered lists, insert dividers, link selected text or undo an edit.

- **Note** and **Safety warning** wrap the current paragraph, list or selection. Inside either one you can add headings, multiple paragraphs, lists, media and tables. Click the active button again to remove the box and keep its contents.
- **Image** and **Video** insert a file or HTTPS resource at the cursor. Drag the side handle to resize, or click the media to set the width (10–100% of the available space) and align it left, center or right. Left and right images can wrap the following text at widths up to 80%. On narrow screens the text moves below the image. Use descriptive link text, alt text for images and captioned videos.
- **Table** lets you choose rows, columns and an optional header row. Inside a table, use **Rows**, **Columns** and **Cells** to insert or remove rows and columns, change headers, or merge and split selected cells. Drag a column border to resize it. Tab and Shift+Tab move between cells.
- Choose **Continue below** or press Ctrl+Enter (Cmd+Enter on Mac) to write after a table, note or warning.

Paste a single YouTube link directly into the page or use **Video**. Watch, share, Shorts, live and embed links display a [privacy-enhanced YouTube player](https://support.google.com/youtube/answer/171780?hl=en) in preview and lessons. The player honors start times such as `?t=1m30s`. Check playback in **Preview course**. A separate link opens YouTube if the owner disables embedding. MakerPass stores the URL without downloading the video.

Use **Attach document** for downloads beneath the page. When you edit an older lesson, the editor combines the existing content into one page and places documents in **Attachments**. The published lesson stays unchanged until you publish.

| Upload | Formats | Maximum file size |
| --- | --- | --- |
| Image | JPEG, PNG, GIF, WebP | 10 MiB |
| Video | MP4, WebM, MOV | 250 MiB |
| Document | PDF, TXT, DOCX, PPTX, XLSX | 25 MiB |

Members can access files attached to published courses. Images and supported videos display inline. Video playback depends on browser codec support. Documents download as attachments. Only upload trusted files. Format checks do not scan for malware.

Drafts save after three seconds of inactivity. Use **Save draft** or Ctrl/Cmd+S to save immediately. Wait for **Draft saved** before leaving. **Review course** links to missing content. **Preview course** lets you try the quiz and reveal its answers without recording progress. An administrator can publish once the checks pass. Each course supports up to 30 modules, 150 lessons, 59 attachments per page and 100 questions, with a combined content limit of 500,000 characters including formatting.

For an existing course, select **Edit course**. Changes save privately until **Publish changes** is confirmed. Use **Discard changes** to return to the live course. Publishing keeps the same course ID, machine requirements and onboarding assignments. By default, issued certificates retain their original titles and expiry dates and machine sign-offs remain in force. A changed validity period applies to future certificates and sign-offs.

Select **Require recertification** for changes everyone must complete again. Publishing then expires current course certificates and related machine approvals immediately, restarts unfinished enrollments and clears pending reviews. This can block new access to linked machines, QR job logs and onboarding doors until training is renewed. Saving the draft alone has no effect on access.

### Quizzes and completion

Choose **Add module quiz** under a module to add a quiz after its last lesson. Each module can have one quiz with its own title and completion rule. Use **Reach the pass mark** to set a minimum percentage with unlimited retries. Use **Answer all questions** for a knowledge check that records the score and unlocks the next step on submission, regardless of score.

The **Final quiz** has a separate pass mark. Leave it empty to finish with the last module. Use **Move question** to transfer a question and its answer key to another module or the final quiz. Remove an empty module quiz before publishing.

Use **Question type** to mix formats in any quiz. Each question is worth one point. There is a limit of 100 questions across the course.

| Type | How to set the answer key |
| --- | --- |
| Multiple choice | Enter 2–6 choices and select one correct answer. Existing questions keep this format. |
| Select all that apply | Mark one or more of 2–6 choices. Learners must select the exact set to earn the point. |
| True / false | Select the correct value. |
| Short answer | Enter up to 10 accepted answers. Extra spaces are ignored. Turn on **Match capitalization** to require the same case. |
| Numeric answer | Enter the expected number and an absolute tolerance. A tolerance of zero requires an exact match. Include units in the question and enter a number alone in the answer field. |

Choose **Format** above a question, multiple-choice or select-all answer, or explanation to open the lesson toolbar. Use **Image** next to it for a direct upload or HTTPS image link. An image can be the entire prompt or answer choice. Describe each image in the alt text so learners can distinguish the options without seeing them. Choose neutral filenames and captions that do not give away the answer. Short-answer keys and numeric values are matched directly, and True and False are fixed choices.

Write an optional **Explanation** for each question. Under **After each submission**, independently choose whether to show learners their responses marked right or wrong, the correct answers, and the explanations. All three are off by default. Enabled feedback appears immediately after submission, including before a retry. Explanations can give away the answer, so check the **Learner feedback** section in preview. Leaving the results screen closes the review.

Grading happens on the server. **Reports** shows each quiz's latest score and number of attempts. For learners still studying, publishing changes preserves results for unchanged quizzes, including renamed or reordered modules. Editing explanations or feedback settings keeps existing results. Changing graded questions or the pass mark resets that quiz for those learners. Members already awaiting instructor review or certified keep their status unless recertification is required.

With **Require instructor approval** enabled, completing the online steps sends the learner to **Instructor reviews**. An instructor can request more practice or approve. Otherwise finishing online issues a certificate immediately. Select **Member view** to test with a separate member sign-in.

To try all five formats, run `npm run demo:learning` with Node 24 and open the [local quiz demo](http://127.0.0.1:3826/demo). Choose **Edit sample course** and select **Badge design check** to edit the keys or preview scoring. Choose **Try as a new learner** for a fresh attempt. **Previous** opens the project brief. Each launch of the demo server creates a temporary database and upload directory.

### Taking a course

Open **My learning** and choose **View course** to see the requirements. Select **Start course** to begin. Expand modules in **Course outline** to see their lessons. On small screens, tap **Course outline** above the lesson to open the menu.

**Complete lesson** saves progress and unlocks the next step. Use the outline or **Previous** to revisit a completed lesson. You can review lessons while answering a quiz without losing your selections on that page. Leaving the page clears unsubmitted answers. Reopening the course takes you to your next unfinished step, instructor review, or certificate.

### Course file storage

Course uploads are private files under `learning-uploads/` beside `DB_PATH`. Docker Compose persists them at `./data/learning-uploads/` on the host. Set `LMS_UPLOAD_DIR` in the server environment to choose a different persistent directory. Keep it outside public web roots and grant the dashboard read and write access. If you change this setting, move the existing files with it. SQLite holds file IDs, metadata and course references. **Back up and restore the database and upload directory together.**

On the first startup with legacy course uploads, MakerPass exports the SQLite chunks to disk under the same file IDs. Allow space for the exported files and SQLite transaction logs. The migration drops the chunk table only after exporting every file. If export fails, correct the storage issue and restart. Existing database files may retain unused space for SQLite to reuse.

Uploads use 4 MiB chunks, with a 2 GiB allowance per course for files outside the live version, including pending uploads. Starting an upload cleans up unreferenced files older than a day. Duplicates share files until the last reference is removed.

### Certification and reports

**Certifications** lists current records, serials and validity. **Record equivalent training** requires evidence and issues a certificate across every linked machine. Administrators can revoke a course certificate with a reason. An independent resource-level sign-off still counts until it expires or staff remove it. Both new sign-offs and course certificates use the course duration (0 means no expiry). Expired or revoked certificates require fresh training or verification. Revocation is not a membership hold. Use a hold to suspend all new rotating QR access.

Members can print certificates for published courses. **Reports** shows current progress, quiz attempts and latest scores for non-archived members. A new training cycle replaces the prior progress and certificate in the register. Issuance, feedback, revocation and role changes remain in member activity. Dates are shown in UTC.

## Tests

`npm test` uses disposable SQLite databases, simulated Stripe responses and test email delivery. It never connects to payment services or real access hardware. For an integration check, use Stripe test mode, a separate database and a test controller.
