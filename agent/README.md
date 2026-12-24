# Connect your AI executive director

Use the local Codex connection first. MakerPass holds the records. This MCP server fetches three reports over HTTP. The optional [briefing skill](makerpass-briefing/SKILL.md) tells the model how to interpret the numbers. ChatGPT web can use the same server through a private tunnel when the workspace supports it.

## 1. Set up one reporting identity

1. Use Node 24 on the machine that will run this server. From the project root run `npm ci --prefix agent`. The agent runs separately from the dashboard container.
2. Generate a dedicated random value with `openssl rand -hex 32`. Set it as `DIRECTOR_TOKEN` in the MakerPass server environment and restart the server. Keep it distinct from `SCANNER_TOKEN`, Stripe and RFID credentials. Without this value the endpoint denies access.
3. Outside the repository create a private file such as `~/.config/makerpass/director.env` readable only by the service account (mode 600). Fill in the same token and the origin reachable from the MCP host. Use HTTPS except for loopback. Keep secrets out of chats, source control and skill files.

```dotenv
MAKERPASS_URL=http://127.0.0.1:3000
DIRECTOR_TOKEN=replace-with-the-dedicated-random-value
```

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
| `makerpass_members` | Current membership records, local holds, subscription status counts, additions and newsletter audience size |
| `makerpass_events` | Total check-ins for events ending in the period, ten most attended and next ten scheduled dates |
| `makerpass_operations` | Access attempts by outcome, current machine activity and maintenance alert totals |

All take `days` from 1 through 366, default 30, including today in the shop timezone. Event titles are free text and leave the server. Keep personal information out of titles. Tools omit individual profiles, tickets, emails, credentials and RFID values. They cannot change access, send mail or charge customers. Limit the plugin audience to people allowed to see these reports. Anyone sharing the connection has the same view.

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

3. Keep the client running. With Tunnels Read + Use, open **ChatGPT → Plugins → + → Add custom MCP server**. Choose **Tunnel**, select the workspace tunnel, review the connection and create the plugin. Confirm only the three expected tools appear. [ChatGPT connection steps](https://developers.openai.com/plugins/deploy/connect-chatgpt)
4. Enable the plugin for the executive director and add the briefing instructions. Test the example prompt against the dashboard. If tunnels are unavailable, continue using Codex locally. A hosted alternative would need a separate Streamable HTTP MCP transport and [user authentication](https://developers.openai.com/plugins/build/auth).

Remove or rotate `DIRECTOR_TOKEN` on the dashboard and restart to revoke all access. A future write feature should use a separate identity, specific permissions, staff confirmation and an audit log.
