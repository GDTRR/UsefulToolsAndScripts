# Fabric Connection Access Requirements

## Purpose

The Fabric Connection Access tool provides a local browser interface for
granting a Microsoft Entra user the **User** role on selected Microsoft Fabric
gateway and shareable cloud connections.

The tool uses the signed-in Fabric CLI session and does not maintain a separate
application registration or expose Fabric access tokens to the browser.

## Scope

### In scope

- Listing Fabric connections accessible to the current Fabric CLI identity.
- Searching and filtering connections in the browser.
- Selecting one or more supported gateway or shareable cloud connections.
- Adding a specified Microsoft Entra user to the selected connections.
- Reporting the outcome of each assignment.
- Applying local security controls appropriate for a single-user local tool.

### Out of scope

- Assigning Fabric gateway-level roles.
- Updating or removing existing connection roles.
- Listing every connection in a tenant when the current identity cannot access it.
- Supporting tenant-wide or multi-user authorization.
- Creating or managing Microsoft Entra users.

## Actors

- **User:** Operates the local browser interface.
- **Fabric CLI:** Authenticates to Microsoft Fabric and executes API requests.
- **Fabric API:** Returns connections and accepts role-assignment requests.

## Prerequisites

R-PREREQ-01: The system shall require Node.js 20 or later.

R-PREREQ-02: The system shall require the Microsoft Fabric CLI `fab` to be
installed and available on `PATH`. The recommended uv installation shall be
documented as `uv tool install ms-fabric-cli`.

R-PREREQ-03: The system shall require a Fabric CLI version that supports
`fab api --output_format json`.

R-PREREQ-04: The user shall authenticate before use with `fab auth login`.

R-PREREQ-05: The user shall have sufficient Fabric permissions to list and share
the connections they intend to access.

## Functional Requirements

### Server and session

R-SRV-01: The server shall listen only on the IPv4 loopback address
`127.0.0.1`.

R-SRV-02: The server shall select an available local TCP port automatically.

R-SRV-03: The server shall print the browser URL when it starts.

R-SRV-04: The server shall stop when the process is terminated.

R-SRV-05: The server shall create a unique local request token for each server
process and expose it only through the local session endpoint.

R-SRV-06: The browser shall retrieve the local session token before enabling
API operations.

### Connection discovery

R-CON-01: The user shall be able to request the loading of connections from
Fabric.

R-CON-02: The system shall execute listing operations using the existing Fabric
CLI authentication session.

R-CON-03: The system shall retrieve every page of accessible connections until
pagination is exhausted.

R-CON-04: The system shall reject malformed, repeated, empty, or unsafe Fabric
pagination continuation values.

R-CON-05: The system shall display the connection name, ID, connectivity type,
reported current role, connection type, and connection path when available.

R-CON-06: The system shall report the number of visible connections and the
total number of selected connections.

R-CON-07: The system shall display "(Unnamed connection)" when no connection
name is available.

R-CON-08: The system shall display an empty-state message before connections
are loaded and a no-match message when filters find no connections.

### Connection filtering

R-FLT-01: The user shall be able to search connections by display name.

R-FLT-02: The user shall be able to search connections by connection ID.

R-FLT-03: The user shall be able to search connections by gateway ID.

R-FLT-04: The user shall be able to search connections by connectivity type.

R-FLT-05: The user shall be able to search connections by connection details
type and path.

R-FLT-06: Search comparisons shall be case-insensitive.

R-FLT-07: Leading and trailing whitespace in search text shall be ignored.

R-FLT-08: The user shall be able to show gateway connections, shareable cloud
connections, or all accessible connections. Gateway connections shall be shown
by default.

R-FLT-09: Gateway filtering shall include only these connectivity types:

- `OnPremisesGateway`
- `VirtualNetworkGateway`
- `StreamingVirtualNetworkGateway`

R-FLT-10: The shareable cloud filter shall show connections with connectivity
type `ShareableCloud`.

### Connection selection

R-SEL-01: The user shall be able to select or clear individual supported gateway
and shareable cloud connections.

R-SEL-02: Personal cloud, personal gateway, and unsupported connection types
shall not be selectable.

R-SEL-03: The user shall be able to select all matching supported connections
visible under the active search and type filter.

R-SEL-04: The user shall be able to clear all matching supported connections
visible under the active search and type filter.

R-SEL-05: Selections shall remain selected when they are hidden by search or
filter changes.

R-SEL-06: The selection count shall include hidden selections.

R-SEL-07: Search and filter controls shall be disabled while an operation is in
progress.

R-SEL-08: Assignment controls shall be disabled while an operation is in
progress.

### User assignment

R-ASGN-01: The user shall enter the target user's Microsoft Entra object ID.

R-ASGN-02: Email addresses and application IDs shall not be accepted as the
target user object ID.

R-ASGN-03: The target value shall be validated as a GUID.

R-ASGN-04: The system shall not submit assignment requests unless at least one
supported connection is selected.

R-ASGN-05: Before assignment, the system shall ask the user to confirm the
target user and complete list of selected connections.

R-ASGN-06: The confirmation shall include each selected connection's display
name and ID.

R-ASGN-07: The system shall cancel assignment when the user declines
confirmation.

R-ASGN-08: The system shall assign the role `{ role: "User", principal: {
id: <object-id>, type: "User" } }`.

R-ASGN-09: The system shall not remove or update an existing role.

R-ASGN-10: Before assigning a role, the system shall check whether the target
user already has a role assignment on the connection.

R-ASGN-11: If the target user already has access, the system shall report
`Already has access` with the existing role and shall not call the add-role
assignment API.

R-ASGN-12: If Fabric otherwise rejects an assignment, the system shall report
the rejection rather than changing the existing role.

R-ASGN-13: The system shall process selected connections sequentially and
report the outcome for each connection.

R-ASGN-14: Successful assignments and already-existing assignments shall be
removed from the selected set.

R-ASGN-15: Failed assignments shall remain selected for review or retry.

R-ASGN-16: Assignment operations shall be limited to 10,000 connection IDs per
request.

R-ASGN-17: Assignment request connection IDs shall be unique.

R-ASGN-18: Assignment request connection IDs shall belong to connections loaded
by the current connection refresh.

R-ASGN-19: Assignment request connection IDs shall refer to supported gateway
or shareable cloud connections.

### Existing user access review

R-ACCESS-01: The user shall be able to enter a Microsoft Entra object ID in a
separate **Review user access** section.

R-ACCESS-02: The system shall validate the access-review object ID as a GUID.

R-ACCESS-03: The system shall inspect role assignments for all connections
returned by the most recent connection refresh.

R-ACCESS-04: The system shall return only connections where the target principal
has a role assignment.

R-ACCESS-05: Access results shall separately display connection name, connection
ID, connectivity type, and assigned role.

R-ACCESS-06: The access-results table shall support case-insensitive searching
by connection name and connection ID.

R-ACCESS-07: The access-results table may additionally search gateway ID,
connectivity type, connection details type, and connection details path.

R-ACCESS-08: Access lookup failures for individual connections shall be reported
as lookup errors without preventing other connection lookups from completing.

### Running assignment log

R-LOG-01: The system shall maintain a running log for the active assignment
operation.

R-LOG-02: The UI shall display assignment log events while the operation is in
progress without waiting for the complete assignment request to finish.

R-LOG-03: The log shall record operation start and the number of selected
connections.

R-LOG-04: The log shall record an existing-access check for each connection.

R-LOG-05: The log shall identify connections that already have access and shall
not present those cases as assignment failures.

R-LOG-06: The log shall identify when access is being added to each connection.

R-LOG-07: The log shall record successful additions and individual failures.

R-LOG-08: The log shall include a completion summary with added, already-had-
access, and failed counts.

R-LOG-09: Each log entry shall include the connection name or ID when it applies
to a specific connection.

R-LOG-10: The running log shall be per-server-process state and shall be cleared
when a new assignment operation starts.

R-LOG-11: The running-log endpoint shall require the per-run local request token.

### Fabric CLI integration

R-FAB-01: The system shall call Fabric API endpoints through `fab api`.

R-FAB-02: Fabric API calls shall use JSON output and Fabric CLI response parsing.

R-FAB-03: Listing shall call the Fabric connections endpoint.

R-FAB-04: Assignment shall call
`connections/{connection-id}/roleAssignments` using HTTP POST.

R-FAB-05: The system shall parse and surface Fabric CLI failures.

R-FAB-06: The system shall surface HTTP status codes and useful response details
from Fabric.

R-FAB-07: The system shall limit each Fabric CLI process to 270 seconds.

R-FAB-08: The system shall impose a 16 MB maximum output buffer on Fabric CLI
calls.

R-FAB-09: Requests shall be paced with at least 1.3 seconds between starts.

R-FAB-10: HTTP 429 responses shall be retried up to three times.

R-FAB-11: A 429 retry shall wait for the value of Fabric's `Retry-After` header
in seconds.

R-FAB-12: HTTP 429 responses with no valid `Retry-After` value shall fail with
an actionable error.

R-FAB-13: The system shall detect a missing `fab` executable and instruct the
user to install it and authenticate.

### Results and error handling

R-ERR-01: The UI shall display a status message for loading, assignment progress,
completion, and failure.

R-ERR-02: Each assignment result shall identify the connection name and ID.

R-ERR-03: Successful assignment results shall be visually and textually
identified as successes.

R-ERR-04: Failed assignment results shall include the returned error detail.

R-ERR-05: The UI shall show a completion count of successful and failed
assignments.

R-ERR-06: The UI shall warn users to verify assignments in Fabric if a request
cannot return a definitive result.

R-ERR-07: A failed connection refresh shall clear the prior selectable connection
list.

R-ERR-08: JSON request bodies shall be limited to 1 MB.

R-ERR-09: A request larger than 1 MB shall be rejected.

R-ERR-10: Malformed JSON request bodies shall be rejected.

R-ERR-11: Fabric API errors shall not prevent reporting the outcomes of other
selected connections.

R-ERR-12: Only one connection-discovery or assignment operation may run at a
time.

R-ERR-13: Concurrent operations shall receive an HTTP 409 conflict response.

## Security Requirements

R-SEC-01: The browser UI shall use only same-origin resources and API requests.

R-SEC-02: The server shall reject requests with an invalid or missing host
match.

R-SEC-03: The server shall reject cross-origin POST requests.

R-SEC-04: The server shall reject cross-site `Sec-Fetch-Site` requests.

R-SEC-05: Mutating API requests shall require the per-run local request token.

R-SEC-06: Local request-token comparisons shall use constant-time comparison.

R-SEC-07: Mutating API requests shall require JSON content type.

R-SEC-08: The server shall not expose Fabric access tokens or the Fabric CLI
credential cache to the browser.

R-SEC-09: The server shall emit `no-store` cache-control headers.

R-SEC-10: The server shall emit `X-Content-Type-Options: nosniff`.

R-SEC-11: The server shall emit a restrictive content-security policy.

R-SEC-12: The tool shall recognize that loopback access is not a multi-user
security boundary; other processes under the same operating-system account may
access the local interface or CLI session.

## Permissions and Business Rules

R-PERM-01: Listing requires Fabric `Connection.Read.All` or
`Connection.ReadWrite.All`.

R-PERM-02: Adding a user requires `Connection.ReadWrite.All` and
`UserWithReshare` or higher on the connection.

R-PERM-03: Gateway administrator access may satisfy the assignment permission
requirement.

R-PERM-04: Listing access shall not be interpreted as permission to share.

R-PERM-05: The tool shall add connection roles only, never gateway-level roles.

R-PERM-06: Tenant consent or policy may prevent CLI authentication or
assignment.

## Testing and Acceptance

R-TEST-01: Automated tests shall cover all Fabric connection pages being
retrieved.

R-TEST-02: Automated tests shall verify that assignment payloads contain the
supplied user and connection IDs and the `User` role.

R-TEST-03: Automated tests shall verify HTTP 429 handling and `Retry-After`
retry behavior.

R-TEST-04: Automated tests shall verify rejection of malformed CLI responses,
HTTP failures, and repeated pagination tokens.

R-TEST-05: Automated tests shall verify that shareable cloud connections can be
assigned and that personal and unsupported connections cannot be assigned.

R-TEST-06: Automated tests shall verify that individual assignment failures are
returned without aborting remaining assignments.

R-TEST-07: Automated tests shall verify that failed refreshes clear existing
selections.

R-TEST-08: Automated tests shall verify origin, host, token, and content-type
request validation.

R-TEST-09: Automated tests shall verify that each assignment operation writes
start, existing-access, addition, failure, and completion log events.

R-TEST-10: Automated tests shall verify that the running-log endpoint rejects
requests without a valid per-run local request token.
