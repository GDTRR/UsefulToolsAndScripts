# Fabric SQL endpoint metadata connection

Create a **shareable cloud** `FabricSqlEndpointMetadata` connection using a
service principal and an existing [Fabric CLI](https://learn.microsoft.com/en-us/rest/api/fabric/articles/fabric-command-line-interface)
login. Then select the connection in an existing pipeline's refresh activity.
This tool does not update or run pipelines.

## Prerequisites

- Node.js 20+ and a current `fab` CLI. Run `fab auth login` and `fab auth status`.
- Permission to create connections, including `Connection.ReadWrite.All` for
  delegated access. The signed-in CLI identity creates the connection; the
  service principal below is the identity stored in it.
- The service principal's tenant ID and application (client) ID, and a client
  secret or an existing Fabric Azure Key Vault connection referencing it.
- Give the service principal permission to refresh the target SQL analytics
  endpoint: the [refresh API](https://learn.microsoft.com/en-us/rest/api/fabric/sqlendpoint/items/refresh-sql-endpoint-metadata)
  requires Contributor or higher on its workspace. Tenant policy can also
  restrict service principal access.

The script checks Fabric's supported connection types before creation. It
requires the `FabricSqlEndpointMetadata.Actions` creation method and
`ServicePrincipal` credentials. Fabric reports `NotEncrypted` as the supported
**connection test** encryption setting for this connector; this is not a
claim about transport encryption or encryption of credentials at rest.
Creation can still fail due to permissions, tenant policy, credentials, or
service-side validation.

## Create

From this directory, run:

```sh
node create-connection.mjs
```

The script displays the signed-in Fabric CLI operator, then prompts for the
connection name, tenant ID, application (client) ID, and either a client
secret or a Fabric Key Vault connection ID and secret name. A typed client
secret is hidden. It displays the proposed API URL and JSON body with the
secret redacted; type `YES` to proceed. Any other response cancels without
creating a connection. An interactive terminal is required.

Existing command-line options are also supported, but still require interactive
confirmation. For example, with a Fabric Key Vault connection:

```sh
node create-connection.mjs \
  --name "LAKEHOUSE_REFRESH_SHARED" \
  --tenant-id "TENANT-GUID" \
  --client-id "APPLICATION-CLIENT-GUID" \
  --key-vault-connection-id "FABRIC-KEY-VAULT-CONNECTION-GUID" \
  --secret-name "SECRET-NAME"
```

For command-line options without a Key Vault reference, supply the secret in
the `FABRIC_SP_SECRET` environment variable. The no-argument interactive mode
prompts for the secret instead.

Never put the secret in a command argument or
commit it to a file. The script passes the request through a temporary,
owner-only file because `fab api` accepts request bodies from a file; it
removes the file after the request, including ordinary failures. An abrupt
termination can leave that file behind in the system temporary directory.
Environment variables and owner-readable files are not a security boundary
against other processes running as your account. Prefer the Key Vault reference
when available.

On success, record the connection ID. On a timeout or ambiguous error, check
Manage connections and gateways before retrying; the connection might already
have been created. The script does not automatically retry creation.

## Share and use

1. In **Manage connections and gateways**, find the new connection and use
   **Manage users** to grant the appropriate people or groups access. A
   shareable connection is not automatically shared with everyone.
2. Open the existing pipeline, select its **Refresh SQL analytics endpoint**
   activity, and select the new connection in **Settings**. Save the pipeline.
3. Run and monitor the pipeline; check the activity output as well as its
   overall status. Verify that scheduled runs use an appropriately authorized
   identity. See the [activity documentation](https://learn.microsoft.com/en-us/fabric/data-factory/refresh-sql-endpoint-activity).

If the connection cannot be selected or fails at runtime, check the connection
permissions, workspace access, and Fabric's error details. This script does not
change pipeline ownership or schedules.

## Tests

Run `node --test` in this directory. Tests use a fake CLI and do not call Fabric.
