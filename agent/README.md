# Connect your AI executive director

Use the local Codex connection first. MakerPass holds the records. This MCP server supports three aggregate reports and a separately authorized list of email addresses. The optional [briefing skill](makerpass-briefing/SKILL.md) tells the model how to interpret the numbers. ChatGPT web can use the same server through a private tunnel when the workspace supports it.

## 1. Choose what the assistant can read

1. Use Node 24 on the machine that will run this server. From the project root run `npm ci --prefix agent`. The agent runs separately from the dashboard container.
2. Set `DIRECTOR_TOKEN` for the reports and/or `NOTIFICATION_EMAILS_TOKEN` for the opted-in email list in the MakerPass server environment. Generate a different secret for each with `openssl rand -hex 32`. Keep them distinct from scanner, Stripe and controller credentials. Restart MakerPass.
3. Create a private file such as `~/.config/makerpass/director.env` outside the repository, readable only by the service account (mode 600). Copy the matching values for only the tools this connection should expose. Omit the other lines. Use HTTPS except for loopback. Keep secrets out of chats, source control and skill files.

```dotenv
MAKERPASS_URL=http://127.0.0.1:3000
DIRECTOR_TOKEN=replace-with-the-reporting-secret
NOTIFICATION_EMAILS_TOKEN=replace-with-the-separate-recipient-secret
```

Everyone sharing a connection can use all its tools. Keep the recipient credential on a private connection for authorized staff. Restart the MCP process after changing its environment. To verify with synthetic data from the project root, run `npm run build` then `npm test --prefix agent`.

## 2. Add the server to Codex

Open **Settings → MCP servers → Add server**. Choose **STDIO**, name it `makerpass` and use the result of `which node` for the command. Enter the two arguments shown below as separate values. Use absolute paths. Alternatively add this section to your existing `~/.codex/config.toml` and start a new session. [Codex MCP configuration](https://developers.openai.com/codex/mcp/)

```toml
[mcp_servers.makerpass]
command = "node"
args = [
  "--env-file=/Users/spencerkuzara/.config/makerpass/director.env",
  "/Users/spencerkuzara/Development/Projects/makerpass_dashboard/agent/server.js"
]
```

If the app can't find Node, set `command` to its absolute path. To include the skill, make the `makerpass-briefing` folder available in your Codex skills directory, for example under `~/.agents/skills/`. You can also give your director the instructions directly.

Try asking “Use the MakerPass tools to prepare a 30-day board update. Include new records, upcoming classes, best attendance, overdue maintenance and three recommendations. Distinguish current totals from changes.”

| Tool | Result |
| --- | --- |
| `makerpass_members` | Current membership records, local holds, subscription status counts, additions and notification recipient count |
| `makerpass_events` | Total check-ins for events ending in the period, ten most attended and next ten scheduled dates |
| `makerpass_operations` | Access attempts by outcome, current machine activity and maintenance alert totals |

The three reports take `days` from 1 through 366, default 30, including today in the shop timezone. Event titles are free text and leave the server. Keep personal information out of titles. Reports omit individual profiles, tickets, emails and credentials. They cannot change access, send mail or charge customers. Limit the plugin audience to people allowed to see these reports. Anyone sharing the connection has the same view.

### Gmail recipient list

With the recipient credential, ask “Get a fresh list of everyone who opted in to email notifications for Gmail Bcc. Include all pages and give me the total. Do not send anything.”

`makerpass_notification_emails` reads up to 200 addresses at a time, including guests and anyone still opted in after leaving. Call without arguments first, then pass each `nextCursor` as `cursor` until null. If consent changes, discard earlier pages and start again. Each export is a snapshot. Refresh before each mailing. The tool cannot send email or change preferences. Handle opt-out replies in **Members → Export lists**.

## 3. Optional ChatGPT web connection

[Secure MCP Tunnel](https://developers.openai.com/api/docs/guides/secure-mcp-tunnels) lets an always-on host launch this stdio server without opening an inbound port. The dashboard's JSON endpoint is separate from the MCP protocol.

1. Check workspace support for custom MCP servers. In OpenAI Platform create a tunnel associated with the intended ChatGPT workspace. Creation requires Tunnels Read + Manage. Use a restricted runtime credential with Tunnels Read + Use, separate from the MakerPass token.
2. Install the official tunnel client on a host that can reach MakerPass. Configure its `CONTROL_PLANE_API_KEY` in the service environment. Substitute the tunnel ID, Node executable and file paths below.

```sh
tunnel-client init --sample sample_mcp_stdio_local --profile makerpass \
  --tunnel-id YOUR_TUNNEL_ID \
  --mcp-command "/path/to/node --env-file=/private/path/director.env /path/to/agent/server.js"
tunnel-client doctor --profile makerpass --explain
tunnel-client run --profile makerpass
```

3. Keep the client running. With Tunnels Read + Use, open **ChatGPT → Plugins → + → Add custom MCP server**. Choose **Tunnel**, select the workspace tunnel, review the connection and create the plugin. Confirm only the tools you authorized appear. [ChatGPT connection steps](https://developers.openai.com/plugins/deploy/connect-chatgpt)
4. Enable the plugin for the executive director and add the briefing instructions. Test the example prompt against the dashboard. If tunnels are unavailable, continue using Codex locally. A hosted alternative would need a separate Streamable HTTP MCP transport and [user authentication](https://developers.openai.com/plugins/build/auth).

Remove or rotate the corresponding secret on the dashboard and restart to revoke access to those tools. A future write feature should use a separate identity, specific permissions, staff confirmation and an audit log.
