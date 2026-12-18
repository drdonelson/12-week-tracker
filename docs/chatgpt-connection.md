# Connect Execution Tracker to ChatGPT

The production MCP endpoint is `https://yvispazdvgwbnupcywhs.supabase.co/functions/v1/tracker-mcp`.

1. In ChatGPT on the web, open **Plugins → + → Add custom MCP server**. Custom MCP availability depends on your plan, workspace settings and role.
2. Name it **Execution Tracker**. Enter the endpoint above and select **OAuth**. Use OAuth discovery and dynamic registration. Leave custom client credentials empty.
3. Review the connection details and create the plugin. When ChatGPT asks you to connect, sign in to the Execution Tracker and select **Allow read-only access**.
4. Invoke the plugin in a chat and ask for your current priorities or this week's execution score. [ChatGPT custom MCP setup](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt)

The bridge can read your priorities, outstanding tasks, individual tasks, weekly scores and task history. That includes task notes and ownership information. The consent screen also lists any identity fields ChatGPT requests through OpenID Connect. The tracker account owner authorizes access. In the tracker, use **Account → Connected apps** to revoke a grant.

## Approve task updates

ChatGPT can prepare a change file. In **Tasks → Preview task updates**, review the exact changes and select **Apply** yourself. The MCP bridge has no task-update or clinical approval tools. Its OAuth tokens cannot read the raw workspace or invoke the workspace save function. Connecting the plugin grants read access only. [Task change format and review workflow](strategic-accountability.md#interim-file-workflow)

## Production configuration

The bridge uses Supabase Auth's OAuth server and PKCE. OAuth discovery uses the project Auth issuer. The protected resource and tool metadata request `openid`, a supported Supabase OAuth scope. A custom access token hook adds a signed tracker-resource claim and a read entitlement only to grants from OAuth clients whose registered callback URLs all match the ChatGPT callback patterns. The bridge additionally validates the token signature, issuer, audience, expiry, scope, resource, live grant session and the configured tracker account UUID. [OAuth requirements for ChatGPT](https://developers.openai.com/plugins/build/auth) · [Supabase OAuth token security](https://supabase.com/docs/guides/auth/oauth-server/token-security)

Apply `20261218000200_tracker_mcp_boundary.sql` before enabling OAuth. Deploy only the `tracker-mcp` Edge Function and set `TRACKER_MCP_OWNER_ID` to the intended tracker account's UUID. Enable the Auth OAuth server with dynamic registration and set the authorization path to `/` relative to the site's existing URL. Enable the access token hook at `pg-functions://postgres/public/tracker_mcp_token_hook`. After deployment, verify normal browser sync continues and check that an OAuth access token fails against the workspace read and save endpoints. Existing REST integrations keep their separate credential boundary.
