# MakerPass API Documentation

## Rotating QR displays

The ESP32 owns the display and local controls. MakerPass issues URLs, authenticates members and tracks sessions. Run a single MakerPass Node process with a trusted HTTPS `ORIGIN` and terminate TLS at the server or reverse proxy. Use `wss://<host>/ws` with certificate validation. The only HTTP exceptions for generated links are localhost and 127.0.0.1 for development.

### Pair and display

1. In **Resources**, choose **Rotating QR display**. Under **Details**, generate a controller key. Provision that ESP32 with its resource ID and its own key. Only a digest is stored.
2. Open the socket and send the following JSON message. Always use the exact case of the resource ID. A new authenticated connection replaces the previous connection and invalidates its scan. Respond to WebSocket protocol pings with pongs. The server pings at ten-second intervals and disconnects stale displays.
3. Wait for `qr_ready` followed by `qr_code`, `qr_active` or `qr_disabled`. On `auth_error`, clear the display and check credentials. All times ending in `_at` below are Unix milliseconds except `started_at`, which is UTC ISO 8601. Synchronize the device clock before accepting commands.

```json
{"type":"qr_auth","resource_id":"ABC123","controller_key":"<64 hexadecimal characters>"}
```

Example server responses (one object per WebSocket frame, example timestamps only)

```json
{"type":"qr_ready","resource_id":"ABC123","name":"Workshop mill","kind":"machine"}
{"type":"qr_code","url":"https://members.example.org/use/ABC123?code=<opaque>","expires_at":1900000030000}
```

Render the entire URL as a QR code, alongside the resource name. Replace the previous code immediately when a new frame arrives. Never put the controller key in the QR, browser or logs. Clear the display on expiry, command, disconnect or `qr_disabled`. Codes are valid for up to 30 seconds. A new code is sent automatically on rotation or after a command finishes if idle. An active machine displays session status instead of a code.

### Scan and trigger

The phone automatically submits a POST once on opening a live scan in a visible, top-level browser page for an eligible member. A GET alone sends no command. Sign-in can resume an unexpired scan. Missing waivers and training link to the relevant steps, followed by a fresh scan. MakerPass verifies the current code, member eligibility, permissions, waivers and training. It consumes the code before sending one command to that socket. A session owner can request a stop from My account without a code.

```json
{"type":"qr_command","command_id":"4f171635-86ec-455f-bb70-f58861f90c0c","operation":"start","expires_at":1900000010000}
```

| Operation | Controller behavior |
| --- | --- |
| `unlock` | Request the configured door release pulse locally. No session is created. |
| `start` | Arm a machine session subject to local controls. Never start motion from a network message. |
| `stop` | Includes numeric `session_id`. Verify it matches the current local session and confirm the interlock is off. |

Reject late, duplicate, unexpected or mismatched commands. Do not queue commands across connections. Respond within five seconds, echoing the exact command ID and a JSON boolean. Send `ok:false` if local authorization or actuation fails.

```json
{"type":"qr_result","command_id":"4f171635-86ec-455f-bb70-f58861f90c0c","ok":true}
```

A successful start returns the committed session ID. A successful stop or door pulse leads to a fresh display code when enabled.

```json
{"type":"qr_active","session_id":42,"started_at":"2026-12-20T12:00:00.000Z"}
```

If a controller fails during use, staff can replace its key while offline. The replacement receives the open session on authentication. On a physical stop, the paired controller can report the matching session ended. This is also how to reconcile a previously open session after reconnecting and verifying local shutdown.

```json
{"type":"session_end","session_id":42}
```

On timeout or disconnect MakerPass reports an unconfirmed command. An unconfirmed stop leaves the session open. On reconnect, `qr_active` describes a database record only. Never re-enable a machine automatically. Keep independent stop controls and implement local disconnect handling. Administrative disable blocks new access and still allows stopping an existing session. It is not an emergency stop. The firmware and physical interlocks need separate hardware validation.

### Deployment boundaries

The live socket, challenges and pending commands are process-local. A restart invalidates all codes. Reconnect devices after a restart. Sessions and usage survive in SQLite. Neither Vite alone nor a load-balanced set of independent Node processes provides this protocol. Filter `code` query strings from proxy logs and disable caching on member routes. A rotating code limits reuse but does not establish physical presence. A live image can be relayed before expiry. Use an additional on-site check where required.

## Static QR labels

Print only `https://<host>/use/<resource_id>`. GET returns the resource page after member sign-in. The resource configuration chooses the actions. A job-only label opens the existing job flow. A controlled static resource uses the same authenticated `qr_auth` connection and acknowledgement protocol as a rotating display. It receives `{"type":"qr_static"}` when idle, with no timer or display code. Disabled and active states work as above.

The signed-in phone makes two same-origin JSON POSTs to `/use/<resource_id>/challenge` on an explicit tap. The server requires the portal cookie and an Origin matching the configured public origin.

1. Send `{"phase":"issue","operation":"unlock"}` for a door, or use `start` for a machine. The response contains `nonce` (UUID) and `expires_at` (Unix milliseconds). It expires after 45 seconds. No controller command is sent yet.
2. Immediately send `{"phase":"redeem","operation":"unlock","nonce":"<returned UUID>"}`. The nonce is bound to the authenticated member, portal session, resource, operation and live controller socket. MakerPass consumes it before dispatch and rechecks access. A new challenge supersedes an outstanding one for that member on this resource. A disconnect or controller refresh invalidates outstanding requests.
3. A missing member session gives HTTP 401. An invalid origin gives 403. Stale, repeated, mismatched, denied or unconfirmed actions give 409. A successful response requires a matching positive controller acknowledgement. Never automatically retry a failed or unconfirmed action. Session owners use the usual stop form. Access logs use `static_qr` for these events and `qr` for rotating displays.

A copied URL can be used by an eligible member from any location. Keep the challenge out of links, browser storage and logs. This mechanism only limits use of an individual challenge.

Run `npm run build` followed by `node scripts/test-static-qr.js` to exercise the HTTP and WebSocket flow in a disposable database.

### Relay integration

For static access the `qr_command.command_id` is the nonce. Its wire deadline is the earlier of the challenge expiry and five seconds from dispatch. A screen is optional. Integrate [RelayGuard.h](firmware/RelayGuard.h) into the controller’s serialized handler. Keep one guard per controller across reconnects. After checking the resource, operation, synchronized time and local controls, run the action through the guard, for example for an unlock command:

```cpp
static RelayGuard guard;
const int status = guard.run(authenticated, commandId, expiresAtMs, utcNowMs,
    []() { return requestLocalDoorPulse(); });
sendQrResult(commandId, status == 200);
```

The callback and reply functions are firmware integration points. The guard records the ID before actuation, even if the callback fails. It rejects invalid or expired requests (401) and duplicate IDs or a full replay buffer (409). These local status codes map to `ok:false` on the existing WebSocket. Never re-enable a machine on reconnect, persist pending commands across boots or energize motion directly. Validate the hardware separately. Run the host check with `c++ -std=c++11 tests/relay-guard.cpp -o /tmp/makerpass-relay-test && /tmp/makerpass-relay-test`.

## Access history

The signed-in phone submits a rotating code or redeems a static-label challenge. MakerPass checks permissions, billing, holds, waivers and applicable certifications before requesting a controller action. Only a matching controller response confirms a start or unlock. The old shared device key, card scan protocol and HTTP reader endpoints have been retired.

Access history uses `timestamp` (UTC) and `success`. The old `access_time` and `access_granted` columns remain for compatibility. Resource, member, dashboard, director and access-log reads share the same filters. Date ranges include the selected local days through the start of the next day, exclusive. Successful machine starts count once. A separate end row records closure and appears as **Ended**. The session row owns usage. Retention counts include all audit rows. Event attendance lives in the ticket roster and never unlocks a door or machine.

## Ticket scanner

For volunteers, staff can [issue an event-specific scanner link](README.md#volunteer-check-in) on the event page. The browser sends its private credential only to `/check-in/scan` and shares the dashboard’s ticket validation and attendance records. No external integration is required.

Send a POST to `/api/check-in` over HTTPS from a trusted scanner backend. Set `SCANNER_TOKEN` on the dashboard to an independent random secret of at least 32 characters. A missing or short setting disables this endpoint. Keep credentials out of distributed apps and QR codes. Use the authenticated staff page for scanning in a browser.

```http
POST /api/check-in
Authorization: Bearer <SCANNER_TOKEN>
Content-Type: application/json

{"event_id":42,"code":"makerpass:0123456789abcdef0123456789abcdef"}
```

The QR contains the opaque code with the `makerpass:` prefix. Pasted codes also work without the prefix. Use the numeric event ID from the staff event URL. A first successful check-in returns HTTP 200 with `{"checked_in":true,"name":"Example Guest"}`. A duplicate, wrong event or inactive pass returns HTTP 409 with `checked_in:false` and an explanation. Show this to the operator. HTTP 401 indicates failed authentication. Staff can undo a mistake on the roster. Each change records time and source.

## Director reports

`GET /api/director?topic=events&days=30` requires `Authorization: Bearer <DIRECTOR_TOKEN>`. Topics are `members`, `events` and `operations`. Invalid ranges or topics return 400. See the [MCP guide](agent/README.md) for the report definitions and connection options.

`GET /api/director?topic=notification_emails` requires a separate `Authorization: Bearer <NOTIFICATION_EMAILS_TOKEN>`. The server rejects missing secrets, values shorter than 32 characters and reuse of the director or scanner secret. It returns `{emails, total, nextCursor}` with up to 200 addresses per request. Supply `&cursor=<nextCursor>` until the cursor is null. On HTTP 409, discard all earlier pages and restart because consent changed or the cursor was invalid. This list includes everyone opted in, including guests. The members report exposes only the count in `notificationRecipients`.

## Machine jobs and waivers

The machine label opens `/job/{resource_id}`. This is a member form. Each submission uses the member portal session and a single-use request ID. No controller key is embedded in the QR image. Usage accumulates at submission. Missing courses block both form display and submission until completed in the LMS or verified for that machine by staff. The shared report excludes voided jobs. Printed labels cannot control equipment.

Missing any required current waiver blocks new starts and unlocks. The phone links the member to their unsigned waivers. End-of-session operations remain available. Neither job reporting nor LMS completion changes waiver status.

## Machine training

Missing training blocks a machine session and the phone lists the outstanding courses. A machine uses all of its configured course IDs. Each needs either the member's exact LMS completion or a staff verification for that member and machine requirement. No LMS call occurs during a scan. LMS completion never assigns resource permissions or bypasses waivers or holds.

## Learning

MakerPass hosts learning at `/learning` with the existing member session. The old external `POST /api/lms` endpoint returns HTTP 410, including for old launch tokens. Course completions are issued by the integrated course and instructor workflows.

A valid, unexpired certificate satisfies that course on all linked machines. An independent machine-level approval applies only to that requirement. A revoked or expired certificate cannot satisfy a requirement. Rotating displays and printed job forms consult the same local training view. An operator can still end a running machine session when training expires.
