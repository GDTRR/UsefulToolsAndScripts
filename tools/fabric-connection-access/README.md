# Fabric connection access

A local browser UI for adding a Microsoft Entra user to selected Fabric gateway
and shareable cloud connections with the **User** role. It uses your existing Fabric CLI login;
this tool does not require its own app registration.

See [REQUIREMENTS.md](./REQUIREMENTS.md) for the extracted functional,
security, operational, and acceptance requirements.

## Requirements and startup

- Node.js 20 or later.
- [Microsoft Fabric CLI](https://learn.microsoft.com/en-us/rest/api/fabric/articles/fabric-command-line-interface)
  installed and available as `fab` on your PATH. Install it with uv:

  ```sh
  uv tool install ms-fabric-cli
  ```

  A current version with `fab api --output_format json` support is required.
- A Fabric account, permitted to use the Fabric CLI, and access to the relevant
  connections. Tenant consent or policy may affect CLI authentication.

In a terminal, sign in and choose **Interactive with a web browser**:

```sh
fab auth login
fab auth status
```

In this directory run:

```sh
npm start
```

Open the printed `http://127.0.0.1:...` address on the same machine. The port is
chosen automatically. Press Ctrl+C to stop the server. No npm packages need to
be installed. Run `npm test` for the offline tests.

## Use

1. Select **Load connections**. All pages of connections visible to the signed-in
   identity are loaded; this is not necessarily every connection in the tenant.
2. Select **Shareable cloud connections** in the **Show** filter to find cloud
   connections, or **All connections** to see all types. Search by connection
   name, type, path, or ID. Select individual rows or all matching shareable
   connections. Selections remain selected when hidden by a search or filter,
   and the total includes hidden selections.
3. Enter the user's **Microsoft Entra object ID** (a GUID), review the complete
   list in the confirmation dialog, and confirm.
4. Review the result for each connection. Failures remain selected for review.
   If the page disconnects, verify assignments in Fabric before retrying: some
   operations might already have succeeded.
5. Use **Review user access** to check a Microsoft Entra object ID separately.
   The results show each connection where the user has a role assignment,
   including the connection ID and assigned role. Results can be searched by
   connection name or ID.
6. While assignments run, watch the **Running log** for the current connection,
   existing-access checks, additions, failures, and completion summary.

The default view contains standard on-premises, virtual network, and streaming
virtual network gateway connections. Shareable cloud connections can also be
selected. The all-connections view shows personal and other unsupported
connection types for reference, but does not allow selecting them.
This tool adds connection roles, not gateway-level roles. It never removes or
updates an existing role. Fabric may reject an assignment that already exists;
the tool checks existing role assignments first and reports `Already has access`
instead of treating it as a new assignment failure.

## Permissions and limits

Listing requires Fabric `Connection.Read.All` or `Connection.ReadWrite.All`.
Adding a user requires `Connection.ReadWrite.All` and `UserWithReshare` or
higher on the connection, or admin access to its gateway. Listing access alone
does not guarantee permission to share. See Microsoft's documentation for
[listing](https://learn.microsoft.com/en-us/rest/api/fabric/core/connections/list-connections)
and [adding role assignments](https://learn.microsoft.com/en-us/rest/api/fabric/core/connections/add-connection-role-assignment).

Requests are paced, and HTTP 429 responses are retried using Fabric's
`Retry-After` header. Other failures are displayed per connection; a network
error may leave an assignment's outcome unknown.

## Local security

The server listens only on `127.0.0.1`, requires same-origin requests and a
per-run local request token, and does not expose Fabric access tokens to the
browser. Fabric CLI manages authentication and its own token cache. This is a
local convenience tool, not a multi-user security boundary: other processes
running under your account may access its local interface or CLI session.
